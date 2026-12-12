import { describe, expect, it, vi } from 'vitest';
import { makeQuote } from '../test/fixtures';
import { QuoteStore } from './quoteStore';

/** A store whose flushes we trigger by hand, instead of waiting for requestAnimationFrame. */
function manualStore() {
  const pending: (() => void)[] = [];
  const store = new QuoteStore((flush) => pending.push(flush));
  const runFrame = () => pending.splice(0).forEach((f) => f());
  return { store, runFrame, pending };
}

describe('QuoteStore', () => {
  it('notifies only the listeners of fields that changed', () => {
    const { store, runFrame } = manualStore();
    store.applySnapshot([makeQuote('AAA', 100), makeQuote('BBB', 200)], {}, () => true);
    runFrame();

    const ltpA = vi.fn();
    const bidA = vi.fn();
    const ltpB = vi.fn();
    store.subscribe('AAA', 'ltp', ltpA);
    store.subscribe('AAA', 'bid', bidA);
    store.subscribe('BBB', 'ltp', ltpB);

    store.applyDelta({ AAA: { ltp: 101 } });
    runFrame();

    expect(ltpA).toHaveBeenCalledTimes(1);
    expect(bidA).not.toHaveBeenCalled();
    expect(ltpB).not.toHaveBeenCalled();
    expect(store.get('AAA', 'ltp')).toBe(101);
  });

  it('batches many ticks in one frame into a single notification', () => {
    const { store, runFrame, pending } = manualStore();
    store.applySnapshot([makeQuote('AAA', 100)], {}, () => true);
    runFrame();
    const listener = vi.fn();
    store.subscribe('AAA', 'ltp', listener);

    for (let i = 1; i <= 10; i++) store.applyDelta({ AAA: { ltp: 100 + i } });
    expect(pending).toHaveLength(1); // one flush scheduled, not ten
    runFrame();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.get('AAA', 'ltp')).toBe(110);
  });

  it('ignores unchanged values and symbols that are not loaded', () => {
    const { store, runFrame, pending } = manualStore();
    store.applySnapshot([makeQuote('AAA', 100)], {}, () => true);
    runFrame();
    const listener = vi.fn();
    store.subscribe('AAA', 'ltp', listener);

    store.applyDelta({ AAA: { ltp: 100 }, ZZZ: { ltp: 5 } });
    expect(pending).toHaveLength(0);
    expect(store.has('ZZZ')).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });

  it('skips snapshot rows the user deselected while the snapshot was in flight', () => {
    const { store } = manualStore();
    store.applySnapshot([makeQuote('AAA', 100), makeQuote('BBB', 200)], {}, (s) => s === 'AAA');
    expect(store.has('AAA')).toBe(true);
    expect(store.has('BBB')).toBe(false);
  });

  it('keeps a bounded, immutable LTP history for the sparkline', () => {
    const { store } = manualStore();
    store.applySnapshot([makeQuote('AAA', 100)], { AAA: Array.from({ length: 40 }, (_, i) => i) }, () => true);
    const before = store.getHistory('AAA');
    store.applyDelta({ AAA: { ltp: 123 } });
    const after = store.getHistory('AAA')!;
    expect(after).not.toBe(before);
    expect(after).toHaveLength(40);
    expect(after.at(-1)).toBe(123);
  });
});
