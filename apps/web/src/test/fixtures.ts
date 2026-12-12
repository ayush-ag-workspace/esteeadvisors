import type { Quote } from '@mw/shared';

export function makeQuote(symbol: string, ltp: number, overrides: Partial<Quote> = {}): Quote {
  return {
    symbol,
    ltp,
    change: 1,
    changePct: 0.5,
    open: ltp - 1,
    prevClose: ltp - 1,
    dayHigh: ltp + 5,
    dayLow: ltp - 5,
    volume: 1_000_000,
    avgPrice: ltp,
    bid: ltp - 0.05,
    ask: ltp + 0.05,
    high52w: ltp * 1.2,
    low52w: ltp * 0.8,
    ...overrides,
  };
}
