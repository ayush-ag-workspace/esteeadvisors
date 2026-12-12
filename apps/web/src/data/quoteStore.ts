import type { Quote, QuoteField, QuotePatch } from '@mw/shared';

type Listener = () => void;
/** A subscribable cell: one field of one symbol, or a symbol's LTP history. */
export type CellField = QuoteField | 'history';
type Scheduler = (flush: () => void) => void;

const HISTORY_SIZE = 40;
const SEP = '\u0001';
const keyOf = (symbol: string, field: CellField) => symbol + SEP + field;

const rafScheduler: Scheduler = (flush) => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(flush);
  else setTimeout(flush, 16);
};

/**
 * Holds live quotes outside React, so table cells can subscribe one by one.
 *
 *  - Data is updated straight away when a message arrives, but listeners are
 *    notified at most once per animation frame. Several ticks in one frame
 *    produce one render pass.
 *  - Listeners are keyed by "symbol + field". A delta that changes only
 *    RELIANCE.ltp wakes only the components reading RELIANCE.ltp. No row,
 *    table or other cell re-renders.
 *  - Values are primitives, so useSyncExternalStore compares them with
 *    Object.is at no cost.
 */
export class QuoteStore {
  private readonly quotes = new Map<string, Quote>();
  private readonly history = new Map<string, readonly number[]>();
  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly anyListeners = new Set<Listener>();
  private readonly dirty = new Set<string>();
  private flushScheduled = false;

  constructor(private readonly schedule: Scheduler = rafScheduler) {}

  // --- reads ---------------------------------------------------------------

  get(symbol: string, field: QuoteField): number | undefined {
    return this.quotes.get(symbol)?.[field];
  }

  getQuote(symbol: string): Readonly<Quote> | undefined {
    return this.quotes.get(symbol);
  }

  /** Returns an immutable array; a new one is created each time a point is added. */
  getHistory(symbol: string): readonly number[] | undefined {
    return this.history.get(symbol);
  }

  has(symbol: string): boolean {
    return this.quotes.has(symbol);
  }

  // --- writes --------------------------------------------------------------

  /** Stores full rows (initial load, a newly selected symbol, resync). */
  applySnapshot(quotes: Quote[], history: Record<string, number[]>, accept: (symbol: string) => boolean): void {
    for (const next of quotes) {
      if (!accept(next.symbol)) continue; // deselected while the snapshot was in flight
      const prev = this.quotes.get(next.symbol);
      this.quotes.set(next.symbol, { ...next });
      for (const field of Object.keys(next) as (keyof Quote)[]) {
        if (field !== 'symbol' && prev?.[field] !== next[field]) this.markDirty(next.symbol, field);
      }
      const points = history[next.symbol];
      this.history.set(next.symbol, (points?.length ? points : [next.ltp]).slice(-HISTORY_SIZE));
      this.markDirty(next.symbol, 'history');
    }
  }

  /** Applies a tick. Symbols without a snapshot (not selected) are ignored. */
  applyDelta(patches: Record<string, QuotePatch>): void {
    for (const symbol in patches) {
      const quote = this.quotes.get(symbol);
      if (!quote) continue;
      const patch = patches[symbol];
      for (const field in patch) {
        const value = patch[field as QuoteField]!;
        if (quote[field as QuoteField] === value) continue;
        quote[field as QuoteField] = value;
        this.markDirty(symbol, field as QuoteField);
        if (field === 'ltp') this.pushHistory(symbol, value);
      }
    }
  }

  /** Forgets deselected symbols. Their cells have already unmounted. */
  remove(symbols: Iterable<string>): void {
    for (const symbol of symbols) {
      this.quotes.delete(symbol);
      this.history.delete(symbol);
    }
  }

  clear(): void {
    this.remove([...this.quotes.keys()]);
  }

  // --- subscriptions ---------------------------------------------------------

  subscribe(symbol: string, field: CellField, listener: Listener): () => void {
    const key = keyOf(symbol, field);
    let set = this.listeners.get(key);
    if (!set) this.listeners.set(key, (set = new Set()));
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(key);
    };
  }

  /** Called once per flushed frame if anything changed (used by live sorting). */
  subscribeAny(listener: Listener): () => void {
    this.anyListeners.add(listener);
    return () => this.anyListeners.delete(listener);
  }

  /** Delivers pending notifications now. Normally called from requestAnimationFrame. */
  flush = (): void => {
    this.flushScheduled = false;
    if (this.dirty.size === 0) return;
    const keys = [...this.dirty];
    this.dirty.clear();
    for (const key of keys) this.listeners.get(key)?.forEach((listener) => listener());
    this.anyListeners.forEach((listener) => listener());
  };

  /** Number of active cell subscriptions (diagnostics/tests). */
  get listenerCount(): number {
    let n = 0;
    for (const set of this.listeners.values()) n += set.size;
    return n;
  }

  // --- internals -------------------------------------------------------------

  private pushHistory(symbol: string, ltp: number): void {
    const prev = this.history.get(symbol) ?? [];
    const next = prev.length >= HISTORY_SIZE ? [...prev.slice(prev.length - HISTORY_SIZE + 1), ltp] : [...prev, ltp];
    this.history.set(symbol, next);
    this.markDirty(symbol, 'history');
  }

  private markDirty(symbol: string, field: CellField): void {
    this.dirty.add(keyOf(symbol, field));
    if (!this.flushScheduled) {
      this.flushScheduled = true;
      this.schedule(this.flush);
    }
  }
}

export const quoteStore = new QuoteStore();
