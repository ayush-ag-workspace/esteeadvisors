import type { ClientMessage, ServerMessage } from '@mw/shared';
import { quoteStore } from './quoteStore';
import { connectionStore, selectionStore, serverTimeStore, setInstruments } from './stores';

const STALE_AFTER_MS = 5_000; // the server sends a heartbeat every second
const MAX_BACKOFF_MS = 10_000;

/**
 * Owns the single WebSocket connection.
 *
 *  - Turns selection changes into minimal subscribe/unsubscribe messages,
 *    sending only the symbols that were added or removed.
 *  - Reconnects with exponential backoff + jitter, then re-subscribes the
 *    current selection (the server replies with fresh snapshots).
 *  - A watchdog drops connections that are open but silent (half-open sockets).
 *  - Sends incoming data to the stores; React never touches the socket.
 */
export class MarketSocket {
  private ws: WebSocket | null = null;
  /** Symbols the server has been told about on the current connection. */
  private serverSubscriptions = new Set<string>();
  private lastSelection: readonly string[] = selectionStore.get();
  /** True once this connection has received the instrument list; we subscribe only after that. */
  private ready = false;
  private attempt = 0;
  private lastMessageAt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private watchdog: ReturnType<typeof setInterval> | undefined;
  private unsubscribeSelection: (() => void) | undefined;
  private stopped = true;

  constructor(private readonly url: string) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.unsubscribeSelection = selectionStore.subscribe(this.onSelectionChange);
    this.watchdog = setInterval(this.checkStale, 1_000);
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.unsubscribeSelection?.();
    clearInterval(this.watchdog);
    clearTimeout(this.reconnectTimer);
    this.ws?.close();
    this.ws = null;
  }

  /** Refresh button: resend snapshots, or reconnect straight away if we're offline. */
  resync(): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.send({ event: 'resync' });
    } else {
      clearTimeout(this.reconnectTimer);
      this.attempt = 0;
      this.connect();
    }
  }

  // --- connection -------------------------------------------------------------------

  private connect(): void {
    if (this.stopped) return;
    this.ws?.close();
    const ws = new WebSocket(this.url);
    this.ws = ws;

    this.ready = false;
    ws.onopen = () => {
      this.attempt = 0;
      this.lastMessageAt = Date.now();
      this.serverSubscriptions = new Set();
      connectionStore.set('live');
      // Subscriptions are sent when the instrument list arrives (see handle()).
    };
    ws.onmessage = (event: MessageEvent<string>) => {
      if (this.ws !== ws) return;
      this.lastMessageAt = Date.now();
      let message: ServerMessage;
      try {
        message = JSON.parse(event.data) as ServerMessage;
      } catch {
        console.warn('[market-watch] ignored malformed message');
        return;
      }
      try {
        this.handle(message);
      } catch (err) {
        // One bad message must not break the stream.
        console.error('[market-watch] failed to apply message', err);
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return; // an older socket we already replaced
      this.ws = null;
      this.ready = false;
      this.serverSubscriptions = new Set();
      if (this.stopped) return;
      connectionStore.set('reconnecting');
      const delay = Math.min(MAX_BACKOFF_MS, 500 * 2 ** this.attempt++) * (0.5 + Math.random() * 0.5);
      this.reconnectTimer = setTimeout(() => this.connect(), delay);
    };
  }

  private checkStale = (): void => {
    if (this.ws?.readyState === WebSocket.OPEN && Date.now() - this.lastMessageAt > STALE_AFTER_MS) {
      this.ws.close(); // onclose schedules the reconnect
    }
  };

  // --- selection -> subscriptions ---------------------------------------------------

  private onSelectionChange = (): void => {
    const next = selectionStore.get();
    const keep = new Set(next);
    // Drop data for deselected rows straight away, even while offline.
    quoteStore.remove(this.lastSelection.filter((s) => !keep.has(s)));
    this.lastSelection = next;
    this.syncSubscriptions();
  };

  private syncSubscriptions(): void {
    if (!this.ready || this.ws?.readyState !== WebSocket.OPEN) return;
    const wanted = new Set(selectionStore.get());
    const removed = [...this.serverSubscriptions].filter((s) => !wanted.has(s));
    const added = [...wanted].filter((s) => !this.serverSubscriptions.has(s));
    if (removed.length) this.send({ event: 'unsubscribe', data: { symbols: removed } });
    if (added.length) this.send({ event: 'subscribe', data: { symbols: added } });
    this.serverSubscriptions = wanted;
  }

  // --- inbound ------------------------------------------------------------------------

  private handle(message: ServerMessage): void {
    switch (message.type) {
      case 'instruments':
        this.ready = true;
        setInstruments(message.items, message.maxSymbols ?? Infinity); // may prune the selection
        serverTimeStore.set(message.ts);
        this.syncSubscriptions();
        break;
      case 'snapshot': {
        if (!Array.isArray(message.quotes)) break;
        const selected = new Set(selectionStore.get());
        quoteStore.applySnapshot(message.quotes, message.history, (s) => selected.has(s));
        serverTimeStore.set(message.ts);
        break;
      }
      case 'delta':
        if (!message.quotes || typeof message.quotes !== 'object') break;
        quoteStore.applyDelta(message.quotes);
        serverTimeStore.set(message.ts);
        break;
      case 'heartbeat':
        serverTimeStore.set(message.ts);
        break;
      case 'error':
        console.warn('[market-watch] server:', message.message);
        break;
      default:
        break; // unknown message types from a newer server are ignored
    }
  }

  private send(message: ClientMessage): void {
    this.ws?.send(JSON.stringify(message));
  }
}

function defaultUrl(): string {
  const configured = import.meta.env.VITE_WS_URL as string | undefined;
  if (configured) return configured;
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${location.host}/ws`;
}

export const marketSocket = new MarketSocket(defaultUrl());
