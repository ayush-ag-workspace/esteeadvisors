import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { quoteStore } from '../../data/quoteStore';
import { selectionStore, setInstruments } from '../../data/stores';
import { renderTracker } from '../../lib/renderTracker';
import { makeQuote } from '../../test/fixtures';
import { MarketTable } from './MarketTable';
import { LIVE_SORT_INTERVAL_MS } from './useSortedSymbols';

/**
 * These tests check the main performance claim: a price tick re-renders only
 * the cells whose values changed. No row, no table, no other cell.
 */

const rendered = () => [...renderTracker.counts.keys()].sort();

function tick(fn: () => void) {
  act(() => {
    fn();
    quoteStore.flush();
  });
}

beforeEach(() => {
  setInstruments([
    { symbol: 'AAA', name: 'Alpha Ltd' },
    { symbol: 'BBB', name: 'Beta Corp' },
    { symbol: 'CCC', name: 'Gamma Inc' },
  ], 200);
  quoteStore.clear();
  selectionStore.set(['AAA', 'BBB']);
  renderTracker.enabled = true;

  render(<MarketTable />);
  tick(() => quoteStore.applySnapshot([makeQuote('AAA', 100), makeQuote('BBB', 200)], {}, () => true));
  renderTracker.reset();
});

afterEach(() => {
  cleanup();
  renderTracker.enabled = false;
  renderTracker.reset();
  vi.useRealTimers();
});

describe('MarketTable render isolation', () => {
  it('re-renders only the changed cell when one price changes', () => {
    tick(() => quoteStore.applyDelta({ AAA: { ltp: 101 } }));
    // The LTP cell and the sparkline (which plots LTP history) both display LTP.
    expect(rendered()).toEqual(['AAA:ltp', 'AAA:trend']);
  });

  it('re-renders exactly the changed fields across several symbols', () => {
    tick(() => quoteStore.applyDelta({ AAA: { bid: 99.9 }, BBB: { dayHigh: 250 } }));
    expect(rendered()).toEqual(['AAA:bid', 'BBB:dayHigh']);
  });

  it('does not re-render when the displayed text would not change', () => {
    tick(() => quoteStore.applyDelta({ AAA: { volume: 1_000_050 } })); // still "1.0M"
    expect(rendered()).toEqual([]);
  });

  it('adds a newly selected stock without re-rendering existing rows', () => {
    act(() => selectionStore.set(['AAA', 'BBB', 'CCC']));
    const keys = rendered();
    expect(keys).toContain('table');
    expect(keys).toContain('row:CCC');
    expect(keys.filter((k) => k.includes('AAA') || k.includes('BBB'))).toEqual([]);
    expect(screen.getByText('CCC')).toBeTruthy();
  });

  it('removes a deselected stock immediately without re-rendering the others', () => {
    act(() => selectionStore.set(['BBB']));
    expect(screen.queryByText('AAA')).toBeNull();
    expect(rendered().filter((k) => k.includes('BBB'))).toEqual([]);
  });

  it('sorts by LTP by moving rows, not re-rendering cells, and re-sorts live at most once per second', () => {
    vi.useFakeTimers();
    const order = () => screen.getAllByRole('row').slice(1).map((r) => r.querySelector('td')!.textContent);

    fireEvent.click(screen.getByRole('button', { name: /LTP/ })); // high → low
    expect(order()).toEqual(['BBB', 'AAA']);
    expect(rendered().filter((k) => k.includes(':') || k.startsWith('row:'))).toEqual([]);

    renderTracker.reset();
    tick(() => quoteStore.applyDelta({ AAA: { ltp: 300 } }));
    expect(order()).toEqual(['BBB', 'AAA']); // not yet: live re-sort is throttled
    act(() => vi.advanceTimersByTime(LIVE_SORT_INTERVAL_MS));
    expect(order()).toEqual(['AAA', 'BBB']);
    expect(rendered().filter((k) => k.startsWith('row:'))).toEqual([]);
  });
});
