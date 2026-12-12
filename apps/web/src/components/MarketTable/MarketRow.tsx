import { memo } from 'react';
import { renderTracker } from '../../lib/renderTracker';
import { columnClassName } from './classNames';
import { COLUMNS } from './columns';
import styles from './MarketTable.module.css';

/**
 * One table row. Memoised on `symbol` only: it renders once on mount and is
 * never re-rendered by price ticks (its cells subscribe on their own). When
 * the sort order changes, React moves the existing <tr> by key.
 */
export const MarketRow = memo(function MarketRow({ symbol }: { symbol: string }) {
  renderTracker.track(`row:${symbol}`);
  return (
    <tr className={styles.row}>
      {COLUMNS.map((column) => (
        <td key={column.id} className={columnClassName(column, styles.td)}>
          <column.Cell symbol={symbol} />
        </td>
      ))}
      <td className={styles.filler} aria-hidden />
    </tr>
  );
});
