import type { QuoteField } from '@mw/shared';
import { useCallback, useSyncExternalStore } from 'react';
import { useStore } from '../lib/createStore';
import { quoteStore } from './quoteStore';
import { type InstrumentsState, connectionStore, instrumentsStore, selectionStore, serverTimeStore } from './stores';

/** Subscribes to ONE field of ONE symbol. Re-renders only when that value changes. */
export function useQuoteField(symbol: string, field: QuoteField): number | undefined {
  const subscribe = useCallback((l: () => void) => quoteStore.subscribe(symbol, field, l), [symbol, field]);
  const get = () => quoteStore.get(symbol, field);
  return useSyncExternalStore(subscribe, get, get);
}

/**
 * Like useQuoteField, but re-renders only when `select(value)` changes. For
 * example, volume grows on every trade, but its formatted "12.5M" changes far
 * less often. `select` must be a stable (module-level) function returning a primitive.
 */
export function useQuoteSelect<T>(symbol: string, field: QuoteField, select: (value: number) => T): T | undefined {
  const subscribe = useCallback((l: () => void) => quoteStore.subscribe(symbol, field, l), [symbol, field]);
  const get = () => {
    const value = quoteStore.get(symbol, field);
    return value === undefined ? undefined : select(value);
  };
  return useSyncExternalStore(subscribe, get, get);
}

export function useHistory(symbol: string): readonly number[] | undefined {
  const subscribe = useCallback((l: () => void) => quoteStore.subscribe(symbol, 'history', l), [symbol]);
  const get = () => quoteStore.getHistory(symbol);
  return useSyncExternalStore(subscribe, get, get);
}

const identity = <T,>(x: T) => x;
const selectList = (s: InstrumentsState) => s.list;
const selectLoaded = (s: InstrumentsState) => s.loaded;
const selectMaxSymbols = (s: InstrumentsState) => s.maxSymbols;
/** Whole seconds, so the clock re-renders once per second however often ticks arrive. */
const selectSecond = (ts: number | null) => (ts === null ? null : Math.floor(ts / 1000));

export const useSelection = () => useStore(selectionStore, identity);
export const useInstruments = () => useStore(instrumentsStore, selectList);
export const useInstrumentsLoaded = () => useStore(instrumentsStore, selectLoaded);
export const useMaxSymbols = () => useStore(instrumentsStore, selectMaxSymbols);
export const useConnectionStatus = () => useStore(connectionStore, identity);
export const useServerSecond = () => useStore(serverTimeStore, selectSecond);

export function useInstrumentName(symbol: string): string | undefined {
  const select = useCallback((s: InstrumentsState) => s.names.get(symbol), [symbol]);
  return useStore(instrumentsStore, select);
}
