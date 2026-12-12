import type { ColumnDef } from './columns';
import styles from './MarketTable.module.css';

const STICKY = [styles.sticky0, styles.sticky1, styles.sticky2];

/** Class names for a th/td: sticky offset, the edge column that casts the shadow, and per-column styles. */
export function columnClassName(column: ColumnDef, base: string): string {
  let cls = base;
  if (column.sticky !== undefined) cls += ` ${styles.sticky} ${STICKY[column.sticky]}`;
  if (column.sticky === 2) cls += ` ${styles.stickyEdge}`;
  if (column.id === 'symbol') cls += ` ${styles.firstCol}`;
  return cls;
}
