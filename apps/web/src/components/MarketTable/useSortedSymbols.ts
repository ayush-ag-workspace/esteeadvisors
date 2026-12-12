import { useCallback, useRef, useSyncExternalStore } from 'react';
import { quoteStore } from '../../data/quoteStore';
import type { SortState } from './HeaderCell';

/** How often rows may re-order when sorting by a live value (LTP / Change %). */
export const LIVE_SORT_INTERVAL_MS = 1_000;

/**
 * Returns the row order for the current selection and sort.
 *
 *  - No sort: selection order (the order stocks were added).
 *  - Symbol: sorted once whenever the selection changes.
 *  - LTP / Change %: re-checked at most once per second, and only if some
 *    quote changed. A new array is returned only if the order actually
 *    changed, so the table body doesn't re-render for nothing and rows don't
 *    jump around on every tick.
 */
export function useSortedSymbols(selection: readonly string[], sort: SortState | null): readonly string[] {
  const cache = useRef<readonly string[]>(selection);

  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!sort || sort.key === 'symbol') return () => {};
      let dirty = false;
      const unsubscribe = quoteStore.subscribeAny(() => {
        dirty = true;
      });
      const timer = setInterval(() => {
        if (!dirty) return;
        dirty = false;
        onChange();
      }, LIVE_SORT_INTERVAL_MS);
      return () => {
        unsubscribe();
        clearInterval(timer);
      };
    },
    [sort],
  );

  const getSnapshot = useCallback(() => {
    const next = sortSymbols(selection, sort);
    if (sameOrder(next, cache.current)) return cache.current;
    cache.current = next;
    return next;
  }, [selection, sort]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function sortSymbols(selection: readonly string[], sort: SortState | null): readonly string[] {
  if (!sort) return selection;
  const factor = sort.dir === 'asc' ? 1 : -1;
  if (sort.key === 'symbol') {
    return [...selection].sort((a, b) => factor * a.localeCompare(b));
  }
  const key = sort.key;
  return [...selection].sort((a, b) => {
    const va = quoteStore.get(a, key);
    const vb = quoteStore.get(b, key);
    // Rows still loading go last, whatever the direction.
    if (va === undefined || vb === undefined) return va === vb ? 0 : va === undefined ? 1 : -1;
    return factor * (va - vb) || a.localeCompare(b);
  });
}

function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
