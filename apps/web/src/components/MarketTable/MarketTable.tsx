import { useCallback, useEffect, useRef, useState } from 'react';
import { useConnectionStatus, useInstrumentsLoaded, useSelection } from '../../data/hooks';
import { renderTracker } from '../../lib/renderTracker';
import { COLUMNS, type SortKey, TABLE_MIN_WIDTH } from './columns';
import { HeaderCell, type SortState } from './HeaderCell';
import { MarketRow } from './MarketRow';
import { useSortedSymbols } from './useSortedSymbols';
import styles from './MarketTable.module.css';

/** First click: symbols A→Z, numbers high→low. Second click reverses. Third click clears the sort. */
function nextSort(current: SortState | null, key: SortKey): SortState | null {
  const first = key === 'symbol' ? 'asc' : 'desc';
  if (!current || current.key !== key) return { key, dir: first };
  if (current.dir === first) return { key, dir: first === 'asc' ? 'desc' : 'asc' };
  return null;
}

/**
 * Hand-built table (no table library).
 *  - Horizontal + vertical scrolling in one container; the header row and the
 *    first three columns are `position: sticky`.
 *  - `table-layout: fixed` + <colgroup> widths: changing digits can't reflow.
 *  - Re-renders only when the selection or the row order changes. Ticks go
 *    straight to the cells.
 */
export function MarketTable() {
  const selection = useSelection();
  const instrumentsLoaded = useInstrumentsLoaded();
  // While disconnected the last known values stay on screen, dimmed, so they're not mistaken for live data.
  const stale = useConnectionStatus() !== 'live';
  const [sort, setSort] = useState<SortState | null>(null);
  const order = useSortedSymbols(selection, sort);
  const scrollRef = useStickyEdgeShadow();
  const onSort = useCallback((key: SortKey) => setSort((s) => nextSort(s, key)), []);
  renderTracker.track('table');

  return (
    <div className={`${styles.wrap} ${stale ? styles.stale : ''}`} aria-busy={stale || undefined}>
      <div
        ref={scrollRef}
        className={styles.scroller}
        role="region"
        aria-label="Market watch"
        tabIndex={0}
      >
        <table className={styles.table} style={{ width: `max(100%, ${TABLE_MIN_WIDTH})` }}>
          <colgroup>
            {COLUMNS.map((c) => (
              <col key={c.id} style={{ width: c.width }} />
            ))}
            <col />
          </colgroup>
          <thead>
            <tr>
              {COLUMNS.map((c) => (
                <HeaderCell
                  key={c.id}
                  column={c}
                  activeDir={sort && c.sortKey === sort.key ? sort.dir : null}
                  onSort={onSort}
                />
              ))}
              <th className={`${styles.th} ${styles.filler}`} aria-hidden />
            </tr>
          </thead>
          <tbody>
            {order.map((symbol) => (
              <MarketRow key={symbol} symbol={symbol} />
            ))}
          </tbody>
        </table>
      </div>
      {order.length === 0 && (
        <div className={styles.empty}>
          <strong>No stocks selected</strong>
          <span>{instrumentsLoaded ? 'Use “Select Stocks” above to add stocks to your watchlist.' : 'Connecting to market data…'}</span>
        </div>
      )}
    </div>
  );
}

/**
 * Shows a shadow on the frozen columns only after the user scrolls right.
 * It toggles a class directly on the element, so scrolling never re-renders React.
 */
function useStickyEdgeShadow() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let scrolled = false;
    const update = () => {
      const next = el.scrollLeft > 0;
      if (next !== scrolled) el.classList.toggle(styles.scrolledX, (scrolled = next));
    };
    el.addEventListener('scroll', update, { passive: true });
    update();
    return () => el.removeEventListener('scroll', update);
  }, []);
  return ref;
}
