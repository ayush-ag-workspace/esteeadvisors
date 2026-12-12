import type { Quote, QuoteField, QuotePatch } from '@mw/shared';
import type { InstrumentSeed } from './instruments';

/**
 * Pure price-simulation functions. They have no Nest dependencies, and the
 * random number generator is injected so tests can be deterministic.
 *
 * Invariants kept on every step (and checked by the unit tests):
 *  - prices are multiples of the NSE tick size (₹0.05)
 *  - low52w <= dayLow <= ltp <= dayHigh <= high52w
 *  - bid < ltp < ask
 *  - volume never decreases; avgPrice is the running VWAP
 *  - change / changePct are always consistent with ltp and prevClose
 *  - ltp stays within a ±10% "circuit" band around prevClose
 */

export const TICK_SIZE = 0.05;
const CIRCUIT_BAND = 0.1;
/** Fraction of the distance from prevClose pulled back each tick, so prices don't drift away forever. */
const MEAN_REVERSION = 0.01;

export type Rng = () => number;

/** Mutable simulation state for one instrument. */
export interface SimState {
  quote: Quote;
  /** Sum of price * quantity, used for the running VWAP. */
  turnover: number;
}

export const roundTick = (price: number): number =>
  Math.max(TICK_SIZE, Number((Math.round(price / TICK_SIZE) * TICK_SIZE).toFixed(2)));

export const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Standard normal sample (Box-Muller). */
export function gaussian(rng: Rng): number {
  const u = 1 - rng(); // (0, 1], so log(u) is finite
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function spreadAround(ltp: number, rng: Rng): Pick<Quote, 'bid' | 'ask'> {
  const bidTicks = 1 + Math.floor(rng() * 2);
  const askTicks = 1 + Math.floor(rng() * 2);
  return {
    bid: roundTick(Math.max(TICK_SIZE, ltp - bidTicks * TICK_SIZE)),
    ask: roundTick(ltp + askTicks * TICK_SIZE),
  };
}

function changeOf(ltp: number, prevClose: number): Pick<Quote, 'change' | 'changePct'> {
  const change = round2(ltp - prevClose);
  return { change, changePct: round2((change / prevClose) * 100) };
}

/** Builds a consistent opening state from a seed. */
export function createSimState(seed: InstrumentSeed, rng: Rng): SimState {
  const ltp = roundTick(seed.ltp);
  const pct = seed.changePct ?? (rng() - 0.5) * 4; // ±2%
  const prevClose = roundTick(ltp / (1 + pct / 100));

  let dayHigh: number;
  let dayLow: number;
  let open: number;
  if (seed.dayHigh !== undefined && seed.dayLow !== undefined) {
    dayHigh = roundTick(Math.max(seed.dayHigh, ltp));
    dayLow = roundTick(Math.min(seed.dayLow, ltp));
    open = roundTick(clamp(prevClose * (1 + (rng() - 0.5) * 0.004), dayLow, dayHigh));
  } else {
    open = roundTick(prevClose * (1 + (rng() - 0.5) * 0.01));
    dayHigh = roundTick(Math.max(open, ltp) * (1 + rng() * 0.006));
    dayLow = roundTick(Math.min(open, ltp) * (1 - rng() * 0.006));
  }

  const high52w = roundTick(Math.max(seed.high52w ?? dayHigh * (1.05 + rng() * 0.25), dayHigh));
  const low52w = roundTick(Math.min(seed.low52w ?? dayLow * (0.95 - rng() * 0.25), dayLow));
  const volume = seed.volume ?? Math.round(1_000_000 + rng() * 14_000_000);
  const avgPrice = round2((dayHigh + dayLow + ltp) / 3);

  return {
    turnover: avgPrice * volume,
    quote: {
      symbol: seed.symbol,
      ltp,
      ...changeOf(ltp, prevClose),
      open,
      prevClose,
      dayHigh,
      dayLow,
      volume,
      avgPrice,
      ...spreadAround(ltp, rng),
      high52w,
      low52w,
    },
  };
}

/**
 * Advances one instrument by one trade. Mutates `state` and returns only the
 * fields whose values actually changed (never an empty object).
 */
export function stepSimState(state: SimState, volatility: number, rng: Rng): QuotePatch {
  const q = state.quote;
  const before: Quote = { ...q };

  // Random walk with a weak pull towards the previous close, clamped to the circuit band.
  const deviation = q.ltp / q.prevClose - 1;
  const move = volatility * gaussian(rng) - MEAN_REVERSION * deviation;
  const ltp = roundTick(
    clamp(q.ltp * (1 + move), q.prevClose * (1 - CIRCUIT_BAND), q.prevClose * (1 + CIRCUIT_BAND)),
  );

  // Every step is a trade, so volume always grows.
  const quantity = 50 * (1 + Math.floor(rng() * 200));
  state.turnover += quantity * ltp;
  q.volume += quantity;
  q.avgPrice = round2(state.turnover / q.volume);

  if (ltp !== q.ltp) {
    q.ltp = ltp;
    Object.assign(q, changeOf(ltp, q.prevClose), spreadAround(ltp, rng));
    if (ltp > q.dayHigh) q.dayHigh = ltp;
    if (ltp < q.dayLow) q.dayLow = ltp;
    if (q.dayHigh > q.high52w) q.high52w = q.dayHigh;
    if (q.dayLow < q.low52w) q.low52w = q.dayLow;
  }

  return diffQuotes(before, q);
}

const FIELDS: readonly QuoteField[] = [
  'ltp', 'change', 'changePct', 'open', 'prevClose', 'dayHigh', 'dayLow',
  'volume', 'avgPrice', 'bid', 'ask', 'high52w', 'low52w',
];

export function diffQuotes(before: Quote, after: Quote): QuotePatch {
  const patch: QuotePatch = {};
  for (const field of FIELDS) {
    if (before[field] !== after[field]) patch[field] = after[field];
  }
  return patch;
}
