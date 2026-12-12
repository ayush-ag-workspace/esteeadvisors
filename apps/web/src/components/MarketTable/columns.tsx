import type { ComponentType } from 'react';
import {
  type CellProps,
  ChangeCell,
  ChangePctCell,
  CompanyCell,
  LtpCell,
  SymbolCell,
  TrendCell,
  VolumeCell,
  createPriceCell,
} from './cells';

export type SortKey = 'symbol' | 'ltp' | 'changePct';

export interface ColumnDef {
  id: string;
  /** Visible header text ('' for the trend column, which is blank in the design). */
  header: string;
  /** Accessible name, if different from `header`. */
  label?: string;
  /** CSS width. The sticky columns use variables so mobile can make them narrower. */
  width: string;
  /** Position among the sticky (frozen) columns on the left. */
  sticky?: 0 | 1 | 2;
  sortKey?: SortKey;
  Cell: ComponentType<CellProps>;
}

/**
 * The single source of truth for the table layout. Header and rows are both
 * generated from this list. Widths come from the reference design.
 */
export const COLUMNS: readonly ColumnDef[] = [
  { id: 'symbol', header: 'Symbol', width: 'var(--col-symbol)', sticky: 0, sortKey: 'symbol', Cell: SymbolCell },
  { id: 'company', header: 'Company', width: 'var(--col-company)', sticky: 1, Cell: CompanyCell },
  { id: 'ltp', header: 'LTP', label: 'Last traded price', width: 'var(--col-ltp)', sticky: 2, sortKey: 'ltp', Cell: LtpCell },
  { id: 'changePct', header: 'Change %', width: '95px', sortKey: 'changePct', Cell: ChangePctCell },
  { id: 'trend', header: '', label: 'Trend', width: '83px', Cell: TrendCell },
  { id: 'dayHigh', header: 'Day High', width: '101px', Cell: createPriceCell('dayHigh') },
  { id: 'dayLow', header: 'Day Low', width: '93px', Cell: createPriceCell('dayLow') },
  { id: 'volume', header: 'Volume', width: '84px', Cell: VolumeCell },
  { id: 'high52w', header: '52W High', width: '93px', Cell: createPriceCell('high52w') },
  { id: 'low52w', header: '52W Low', width: '93px', Cell: createPriceCell('low52w') },
  { id: 'open', header: 'Open', width: '93px', Cell: createPriceCell('open') },
  { id: 'prevClose', header: 'Prev Close', width: '97px', Cell: createPriceCell('prevClose') },
  { id: 'change', header: 'Change', label: 'Change (₹)', width: '84px', Cell: ChangeCell },
  { id: 'avgPrice', header: 'Avg Price', width: '97px', Cell: createPriceCell('avgPrice') },
  { id: 'bid', header: 'Bid', width: '93px', Cell: createPriceCell('bid') },
  { id: 'ask', header: 'Ask', width: '93px', Cell: createPriceCell('ask') },
];

/** Sum of all widths. Fixed widths mean ticking digits never cause a reflow. */
export const TABLE_MIN_WIDTH = `calc(${COLUMNS.map((c) => c.width).join(' + ')})`;
