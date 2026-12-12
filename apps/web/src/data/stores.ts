import type { Instrument } from '@mw/shared';
import { createStore } from '../lib/createStore';

// --- connection ----------------------------------------------------------------

export type ConnectionStatus = 'connecting' | 'live' | 'reconnecting';
export const connectionStore = createStore<ConnectionStatus>('connecting');

/** Server timestamp of the latest message (tick or heartbeat); drives the header clock. */
export const serverTimeStore = createStore<number | null>(null);

// --- instruments ------------------------------------------------------------------

export interface InstrumentsState {
  list: readonly Instrument[];
  names: ReadonlyMap<string, string>;
  loaded: boolean;
  /** Per-client subscription limit announced by the server. */
  maxSymbols: number;
}

export const instrumentsStore = createStore<InstrumentsState>({
  list: [],
  names: new Map(),
  loaded: false,
  maxSymbols: Infinity,
});

export function setInstruments(list: Instrument[], maxSymbols: number): void {
  instrumentsStore.set({ list, names: new Map(list.map((i) => [i.symbol, i.name])), loaded: true, maxSymbols });
  // Remove any persisted selections the server no longer offers.
  selectionStore.set((current) => {
    const valid = current.filter((s) => instrumentsStore.get().names.has(s)).slice(0, maxSymbols);
    return valid.length === current.length ? current : valid;
  });
}

// --- selection --------------------------------------------------------------------

const STORAGE_KEY = 'market-watch:selection';
/** Matches the rows in the reference design. */
export const DEFAULT_SELECTION = [
  'RELIANCE', 'TCS', 'HDFCBANK', 'INFY', 'ICICIBANK', 'SBIN', 'BHARTIARTL', 'ITC', 'KOTAKBANK',
];

function loadSelection(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed) && parsed.every((s) => typeof s === 'string')) return unique(parsed);
  } catch {
    // storage unavailable or corrupt: fall back to the default
  }
  return DEFAULT_SELECTION;
}

/** The user's watched symbols, in the order they were added (this is the default row order). */
export const selectionStore = createStore<readonly string[]>(loadSelection());

selectionStore.subscribe(() => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(selectionStore.get()));
  } catch {
    // ignore quota / privacy-mode errors
  }
});

/** Replaces the selection. Duplicates are dropped (they would break row keys) and the server's limit applies. */
export function setSelection(next: readonly string[]): void {
  selectionStore.set(unique(next).slice(0, instrumentsStore.get().maxSymbols));
}

function unique(symbols: readonly string[]): string[] {
  return [...new Set(symbols)];
}

export function removeFromSelection(symbol: string): void {
  selectionStore.set((current) => current.filter((s) => s !== symbol));
}
