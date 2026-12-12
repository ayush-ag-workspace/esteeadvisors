import { memo } from 'react';
import type { ColumnDef, SortKey } from './columns';
import { columnClassName } from './classNames';
import styles from './MarketTable.module.css';

export type SortDirection = 'asc' | 'desc';
export interface SortState {
  key: SortKey;
  dir: SortDirection;
}

interface Props {
  column: ColumnDef;
  /** Direction if this column is the active sort, otherwise null. */
  activeDir: SortDirection | null;
  onSort: (key: SortKey) => void;
}

export const HeaderCell = memo(function HeaderCell({ column, activeDir, onSort }: Props) {
  const { header, label, sortKey } = column;
  const ariaSort = activeDir === 'asc' ? 'ascending' : activeDir === 'desc' ? 'descending' : sortKey ? 'none' : undefined;

  return (
    <th scope="col" className={columnClassName(column, styles.th)} aria-sort={ariaSort} aria-label={label}>
      {sortKey ? (
        <button
          type="button"
          className={styles.sortButton}
          onClick={() => onSort(sortKey)}
          title={`Sort by ${label ?? header}`}
        >
          <span>{header}</span>
          <SortIcon dir={activeDir} />
        </button>
      ) : (
        <span className={styles.thLabel}>{header}</span>
      )}
    </th>
  );
});

function SortIcon({ dir }: { dir: SortDirection | null }) {
  return (
    <svg className={styles.sortIcon} width="8" height="12" viewBox="0 0 8 12" aria-hidden>
      <path d="M4 0.8 7.2 4.6H0.8Z" className={dir === 'asc' ? styles.sortActive : undefined} />
      <path d="M4 11.2 0.8 7.4h6.4Z" className={dir === 'desc' ? styles.sortActive : undefined} />
    </svg>
  );
}
