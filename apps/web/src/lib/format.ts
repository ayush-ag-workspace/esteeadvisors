/**
 * Number/date formatting. Intl formatters are expensive to construct, so each
 * one is created once and reused for every cell render.
 */
const price = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
});
const compact1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const datePart = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const timePart = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });

/** 1425.6 -> "₹ 1,425.60" (Indian digit grouping, as in the reference). */
export const formatPrice = (value: number): string => `₹ ${price.format(value)}`;

/** 32.7 -> "+32.70", -13.7 -> "-13.70", 0 -> "0.00" */
export const formatSigned = (value: number): string => signed.format(value);

/** 2.35 -> "+2.35%", -0.72 -> "-0.72%" */
export const formatPercent = (value: number): string => `${signed.format(value)}%`;

/** 12_500_000 -> "12.5M", 950_000 -> "950.0K" (matches the reference's "12.5M"). */
export function formatVolume(value: number): string {
  const abs = Math.abs(value);
  // Thresholds sit just below each power of 1000, so 999,960 becomes "1.0M", not "1,000.0K".
  if (abs >= 999_950_000) return `${compact1.format(value / 1e9)}B`;
  if (abs >= 999_950) return `${compact1.format(value / 1e6)}M`;
  if (abs >= 999.5) return `${compact1.format(value / 1e3)}K`;
  return String(Math.round(value));
}

/** "Nov 17, 2025" */
export const formatDate = (ts: number): string => datePart.format(ts);

/** "02:30:45 PM" */
export const formatTime = (ts: number): string => timePart.format(ts);

/** -1 / 0 / 1, for colouring and arrows. */
export const direction = (value: number): -1 | 0 | 1 => (value > 0 ? 1 : value < 0 ? -1 : 0);
