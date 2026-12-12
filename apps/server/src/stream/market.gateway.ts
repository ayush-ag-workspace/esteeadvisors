import { Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { QuotePatch, ServerMessage } from '@mw/shared';
import { WebSocket } from 'ws';
import { AppConfig } from '../config/app-config';
import { MarketService, type TickChanges } from '../market/market.service';
import { SubscriptionRegistry } from './subscription.registry';

const HEARTBEAT_MS = 1_000;
const PING_MS = 30_000;
/** Largest client message accepted (200 symbols ≈ 3 KB). Bigger frames close the socket. */
const MAX_CLIENT_MESSAGE_BYTES = 16 * 1024;
/** Control messages (subscribe/unsubscribe/resync) per client: burst size and refill per second. */
const CONTROL_BURST = 30;
const CONTROL_REFILL_PER_SEC = 10;

interface Session {
  /** Updates held back while the socket was congested (latest value wins). */
  pending: Record<string, QuotePatch> | null;
  /** Cleared on each ping, set again by the pong. A socket still false at the next ping is dead. */
  alive: boolean;
  /** Token bucket for control messages, so one client can't flood the server with snapshot requests. */
  tokens: number;
  refilledAt: number;
}

export interface StreamStats {
  clients: number;
  subscriptions: number;
  watchedSymbols: number;
  messagesSent: number;
  bytesSent: number;
  conflatedDeliveries: number;
  rateLimited: number;
  lastFanOutMs: number;
}

/**
 * WebSocket endpoint at ws://<host>/ws (raw `ws`, NestJS WsAdapter).
 *
 * Client -> server: { event: 'subscribe' | 'unsubscribe' | 'resync', data }.
 * Server -> client: instruments (once), snapshot (on subscribe/resync),
 * delta (each tick, filtered to the client's own symbols), heartbeat (1/s).
 */
@WebSocketGateway({ path: '/ws', maxPayload: MAX_CLIENT_MESSAGE_BYTES })
export class MarketGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(MarketGateway.name);
  private readonly registry = new SubscriptionRegistry<WebSocket>();
  private readonly sessions = new Map<WebSocket, Session>();
  private readonly timers: NodeJS.Timeout[] = [];
  private unsubscribeTick: (() => void) | null = null;
  private stats = { messagesSent: 0, bytesSent: 0, conflatedDeliveries: 0, rateLimited: 0, lastFanOutMs: 0 };

  constructor(
    private readonly market: MarketService,
    private readonly config: AppConfig,
  ) {}

  // --- lifecycle --------------------------------------------------------------

  onModuleInit(): void {
    this.unsubscribeTick = this.market.onTick((ts, changes) => this.fanOut(ts, changes));
    this.timers.push(
      setInterval(() => this.broadcastHeartbeat(), HEARTBEAT_MS),
      setInterval(() => this.reapDeadSockets(), PING_MS),
    );
    for (const timer of this.timers) timer.unref?.();
  }

  onModuleDestroy(): void {
    this.unsubscribeTick?.();
    for (const timer of this.timers) clearInterval(timer);
  }

  handleConnection(client: WebSocket): void {
    this.sessions.set(client, { pending: null, alive: true, tokens: CONTROL_BURST, refilledAt: Date.now() });
    this.registry.addClient(client);
    client.on('pong', () => {
      const session = this.sessions.get(client);
      if (session) session.alive = true;
    });
    this.send(client, {
      type: 'instruments',
      items: [...this.market.getInstruments()],
      intervalMs: this.market.getSettings().intervalMs,
      maxSymbols: this.config.maxSymbolsPerClient,
      ts: Date.now(),
    });
    this.logger.debug(`Client connected (${this.registry.clientCount} total)`);
  }

  handleDisconnect(client: WebSocket): void {
    this.registry.removeClient(client);
    this.sessions.delete(client);
    this.logger.debug(`Client disconnected (${this.registry.clientCount} total)`);
  }

  // --- client messages ----------------------------------------------------------

  @SubscribeMessage('subscribe')
  onSubscribe(@ConnectedSocket() client: WebSocket, @MessageBody() data: unknown): void {
    if (!this.allowControlMessage(client)) return;
    const requested = this.parseSymbols(client, data);
    if (!requested) return;

    const current = this.registry.symbolsOf(client);
    const fresh = requested.filter((s) => !current.has(s));
    const room = this.config.maxSymbolsPerClient - current.size;
    if (fresh.length > room) {
      this.sendError(client, `Subscription limit is ${this.config.maxSymbolsPerClient} symbols per client`);
    }

    const added = this.registry.subscribe(client, fresh.slice(0, Math.max(0, room)));
    if (added.length > 0) this.sendSnapshot(client, added);
  }

  @SubscribeMessage('unsubscribe')
  onUnsubscribe(@ConnectedSocket() client: WebSocket, @MessageBody() data: unknown): void {
    if (!this.allowControlMessage(client)) return;
    const requested = this.parseSymbols(client, data);
    if (!requested) return;
    const removed = this.registry.unsubscribe(client, requested);
    const pending = this.sessions.get(client)?.pending;
    if (pending) for (const symbol of removed) delete pending[symbol];
  }

  @SubscribeMessage('resync')
  onResync(@ConnectedSocket() client: WebSocket): void {
    if (!this.allowControlMessage(client)) return;
    const session = this.sessions.get(client);
    if (session) session.pending = null; // the snapshot replaces anything held back
    this.sendSnapshot(client, [...this.registry.symbolsOf(client)]);
  }

  // --- distribution ---------------------------------------------------------------

  /**
   * Called once per simulation tick. Builds one batch per client containing
   * only that client's changed symbols, then sends one message per client.
   * Cost ~ sum over changed symbols of their subscriber count.
   */
  private fanOut(ts: number, changes: TickChanges): void {
    if (this.registry.clientCount === 0) return;
    const started = performance.now();

    const batches = new Map<WebSocket, Record<string, QuotePatch>>();
    for (const [symbol, patch] of changes) {
      const subscribers = this.registry.subscribersOf(symbol);
      if (!subscribers) continue; // nobody watches it: no work at all
      for (const client of subscribers) {
        let batch = batches.get(client);
        if (!batch) batches.set(client, (batch = {}));
        batch[symbol] = patch;
      }
    }

    for (const [client, quotes] of batches) this.deliver(client, ts, quotes);
    // Clients with held-back data but nothing new this tick: try to flush them too.
    for (const [client, session] of this.sessions) {
      if (session.pending && !batches.has(client)) this.deliver(client, ts, {});
    }

    this.stats.lastFanOutMs = performance.now() - started;
  }

  /**
   * Sends a delta, or conflates it if the client's socket is congested.
   * A slow client then gets fewer, merged updates (only the latest values)
   * instead of a growing queue, so it can't hold back the server or other clients.
   */
  private deliver(client: WebSocket, ts: number, quotes: Record<string, QuotePatch>): void {
    const session = this.sessions.get(client);
    if (!session || client.readyState !== WebSocket.OPEN) return;

    if (session.pending) {
      // Patch objects are shared between clients, so merge into fresh objects.
      for (const symbol in quotes) session.pending[symbol] = { ...session.pending[symbol], ...quotes[symbol] };
    }

    if (client.bufferedAmount > this.config.maxBufferedBytes) {
      if (!session.pending) {
        session.pending = {};
        for (const symbol in quotes) session.pending[symbol] = { ...quotes[symbol] };
      }
      this.stats.conflatedDeliveries++;
      return;
    }

    const payload = session.pending ?? quotes;
    session.pending = null;
    if (hasKeys(payload)) this.send(client, { type: 'delta', ts, quotes: payload });
  }

  private sendSnapshot(client: WebSocket, symbols: string[]): void {
    this.send(client, {
      type: 'snapshot',
      ts: Date.now(),
      quotes: this.market.getQuotes(symbols),
      history: this.market.getHistory(symbols),
    });
  }

  private broadcastHeartbeat(): void {
    if (this.sessions.size === 0) return;
    const frame = JSON.stringify({ type: 'heartbeat', ts: Date.now() } satisfies ServerMessage);
    for (const client of this.sessions.keys()) this.sendRaw(client, frame);
  }

  private reapDeadSockets(): void {
    for (const [client, session] of this.sessions) {
      if (!session.alive) {
        client.terminate(); // triggers handleDisconnect
        continue;
      }
      session.alive = false;
      client.ping();
    }
  }

  // --- helpers ---------------------------------------------------------------------

  /**
   * Token bucket: allows bursts (e.g. reconnect + fast clicking) but caps a
   * sustained flood. Rejected messages get an error reply, and the connection stays open.
   */
  private allowControlMessage(client: WebSocket): boolean {
    const session = this.sessions.get(client);
    if (!session) return false;
    const now = Date.now();
    session.tokens = Math.min(CONTROL_BURST, session.tokens + ((now - session.refilledAt) / 1000) * CONTROL_REFILL_PER_SEC);
    session.refilledAt = now;
    if (session.tokens < 1) {
      this.stats.rateLimited++;
      this.sendError(client, 'Too many requests: slow down');
      return false;
    }
    session.tokens -= 1;
    return true;
  }

  private parseSymbols(client: WebSocket, data: unknown): string[] | null {
    const symbols = (data as { symbols?: unknown } | null)?.symbols;
    if (
      !Array.isArray(symbols) ||
      symbols.length > this.config.maxSymbolsPerClient * 2 ||
      !symbols.every((s) => typeof s === 'string' && s.length <= 32)
    ) {
      this.sendError(client, `Expected data: { symbols: string[] } (at most ${this.config.maxSymbolsPerClient})`);
      return null;
    }
    const unique = [...new Set(symbols as string[])];
    const unknown = unique.filter((s) => !this.market.has(s));
    if (unknown.length > 0) this.sendError(client, `Unknown symbols ignored: ${unknown.slice(0, 10).join(', ')}`);
    return unique.filter((s) => this.market.has(s));
  }

  private sendError(client: WebSocket, message: string): void {
    this.send(client, { type: 'error', message });
  }

  private send(client: WebSocket, message: ServerMessage): void {
    this.sendRaw(client, JSON.stringify(message));
  }

  private sendRaw(client: WebSocket, frame: string): void {
    if (client.readyState !== WebSocket.OPEN) return;
    client.send(frame);
    this.stats.messagesSent++;
    this.stats.bytesSent += frame.length;
  }

  getStats(): StreamStats {
    return {
      clients: this.registry.clientCount,
      subscriptions: this.registry.subscriptionCount,
      watchedSymbols: this.registry.watchedSymbolCount,
      ...this.stats,
    };
  }
}

function hasKeys(obj: object): boolean {
  for (const _ in obj) return true;
  return false;
}
