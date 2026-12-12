import type { QuoteField } from '@mw/shared';
import { memo, useLayoutEffect, useRef } from 'react';
import { useHistory, useInstrumentName, useQuoteField, useQuoteSelect } from '../../data/hooks';
import { direction, formatPercent, formatPrice, formatSigned, formatVolume } from '../../lib/format';
import { renderTracker } from '../../lib/renderTracker';
import styles from './MarketTable.module.css';

/**
 * Every cell is its own memoised component that subscribes to exactly the data
 * it displays. A row passes only `symbol` (a stable string), so rows never
 * re-render on ticks. Only the cells whose value changed do.
 */
export interface CellProps {
  symbol: string;
}

const DIRECTION_CLASS = { 1: styles.up, 0: styles.flat, '-1': styles.down } as const;

function Skeleton() {
  return <span className={styles.skeleton} aria-label="Loading" />;
}

// --- static cells ---------------------------------------------------------------

export const SymbolCell = memo(function SymbolCell({ symbol }: CellProps) {
  renderTracker.track(`${symbol}:symbol`);
  return <span className={styles.symbol}>{symbol}</span>;
});

export const CompanyCell = memo(function CompanyCell({ symbol }: CellProps) {
  const name = useInstrumentName(symbol);
  renderTracker.track(`${symbol}:company`);
  return (
    <span className={styles.company} title={name}>
      {name ?? '—'}
    </span>
  );
});

// --- live cells -----------------------------------------------------------------

const reducedMotion =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

/** Briefly tints the cell green/red. Uses the Web Animations API, so no React state or re-render. */
function flash(el: HTMLElement | null | undefined, up: boolean): void {
  if (!el || typeof el.animate !== 'function' || reducedMotion?.matches) return;
  const color = up ? 'var(--c-flash-up)' : 'var(--c-flash-down)';
  el.animate(
    [{ boxShadow: `inset 0 0 0 999px ${color}` }, { boxShadow: 'inset 0 0 0 999px transparent' }],
    { duration: 800, easing: 'ease-out' },
  );
}

export const LtpCell = memo(function LtpCell({ symbol }: CellProps) {
  const value = useQuoteField(symbol, 'ltp');
  const ref = useRef<HTMLSpanElement>(null);
  const previous = useRef(value);
  renderTracker.track(`${symbol}:ltp`);

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = value;
    if (before !== undefined && value !== undefined && before !== value) {
      flash(ref.current?.parentElement, value > before);
    }
  }, [value]);

  if (value === undefined) return <Skeleton />;
  return (
    <span ref={ref} className={styles.ltp}>
      {formatPrice(value)}
    </span>
  );
});

export const ChangePctCell = memo(function ChangePctCell({ symbol }: CellProps) {
  const value = useQuoteField(symbol, 'changePct');
  renderTracker.track(`${symbol}:changePct`);
  if (value === undefined) return <Skeleton />;
  const dir = direction(value);
  return (
    <span className={`${styles.change} ${DIRECTION_CLASS[dir]}`}>
      {dir !== 0 && (
        <span className={styles.arrow} aria-hidden>
          {dir > 0 ? '▲' : '▼'}
        </span>
      )}
      {formatPercent(value)}
    </span>
  );
});

export const ChangeCell = memo(function ChangeCell({ symbol }: CellProps) {
  const value = useQuoteField(symbol, 'change');
  renderTracker.track(`${symbol}:change`);
  if (value === undefined) return <Skeleton />;
  return <span className={`${styles.num} ${DIRECTION_CLASS[direction(value)]}`}>{formatSigned(value)}</span>;
});

export const VolumeCell = memo(function VolumeCell({ symbol }: CellProps) {
  // Volume grows on every trade; re-render only when the displayed "12.5M" changes.
  const text = useQuoteSelect(symbol, 'volume', formatVolume);
  renderTracker.track(`${symbol}:volume`);
  if (text === undefined) return <Skeleton />;
  return <span className={styles.num}>{text}</span>;
});

/** Factory for the plain "₹ 1,234.50" columns (day/52W range, open, bid, ...). */
export function createPriceCell(field: QuoteField) {
  const PriceCell = memo(function PriceCell({ symbol }: CellProps) {
    const text = useQuoteSelect(symbol, field, formatPrice);
    renderTracker.track(`${symbol}:${field}`);
    if (text === undefined) return <Skeleton />;
    return <span className={styles.num}>{text}</span>;
  });
  PriceCell.displayName = `PriceCell(${field})`;
  return PriceCell;
}

// --- sparkline ------------------------------------------------------------------------

const SPARK_W = 64;
const SPARK_H = 22;
const SPARK_PAD = 2;

/**
 * A small SVG trend of the latest LTP points. It is coloured by the day's
 * direction (change vs previous close), the same as the Change % cell.
 */
export const TrendCell = memo(function TrendCell({ symbol }: CellProps) {
  const points = useHistory(symbol);
  const dir = useQuoteSelect(symbol, 'changePct', direction);
  renderTracker.track(`${symbol}:trend`);
  if (!points || points.length < 2) return <span className={styles.trendEmpty} />;

  let min = Infinity;
  let max = -Infinity;
  for (const p of points) {
    if (p < min) min = p;
    if (p > max) max = p;
  }
  const range = max - min || 1;
  const stepX = (SPARK_W - SPARK_PAD * 2) / (points.length - 1);
  const coords = points
    .map((p, i) => {
      const x = SPARK_PAD + i * stepX;
      const y = SPARK_PAD + (1 - (p - min) / range) * (SPARK_H - SPARK_PAD * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      className={`${styles.spark} ${dir === undefined ? styles.flat : DIRECTION_CLASS[dir]}`}
      width={SPARK_W}
      height={SPARK_H}
      viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
      role="img"
      aria-label={`${symbol} recent trend`}
    >
      <polyline points={coords} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
});
