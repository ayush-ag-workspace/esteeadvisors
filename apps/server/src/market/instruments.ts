/**
 * Seed data for the simulated market.
 *
 * The first nine entries reproduce the rows in the reference design exactly,
 * so the screen matches the mock-up on first load. The rest are NSE-style
 * large caps with approximate prices; their day and 52-week ranges are
 * generated. If STOCK_COUNT is larger than this list, synthetic instruments
 * (SYM051, SYM052, …) are added.
 */
export interface InstrumentSeed {
  symbol: string;
  name: string;
  ltp: number;
  /** Optional exact values (used for the reference rows). */
  changePct?: number;
  dayHigh?: number;
  dayLow?: number;
  volume?: number;
  high52w?: number;
  low52w?: number;
}

export const SEED_INSTRUMENTS: readonly InstrumentSeed[] = [
  { symbol: 'RELIANCE', name: 'Reliance Industries', ltp: 1425.6, changePct: 2.35, dayHigh: 1430, dayLow: 1398.2, volume: 12_500_000, high52w: 1620, low52w: 1210.3 },
  { symbol: 'TCS', name: 'Tata Consultancy Services', ltp: 3467.8, changePct: 1.21, dayHigh: 3480, dayLow: 3420.5, volume: 8_700_000, high52w: 3950, low52w: 2850.1 },
  { symbol: 'HDFCBANK', name: 'HDFC Bank', ltp: 1892.25, changePct: -0.72, dayHigh: 1905, dayLow: 1880.3, volume: 10_100_000, high52w: 2000, low52w: 1580.2 },
  { symbol: 'INFY', name: 'Infosys', ltp: 1523.1, changePct: 0.88, dayHigh: 1530, dayLow: 1505.2, volume: 7_300_000, high52w: 1780, low52w: 1320.4 },
  { symbol: 'ICICIBANK', name: 'ICICI Bank', ltp: 1305.75, changePct: -0.15, dayHigh: 1314.2, dayLow: 1298, volume: 6_200_000, high52w: 1520.5, low52w: 1180.25 },
  { symbol: 'SBIN', name: 'State Bank of India', ltp: 812.4, changePct: 1.47, dayHigh: 816.6, dayLow: 799.75, volume: 9_800_000, high52w: 950, low52w: 680.2 },
  { symbol: 'BHARTIARTL', name: 'Bharti Airtel', ltp: 1732.2, changePct: -0.33, dayHigh: 1739, dayLow: 1720.1, volume: 5_500_000, high52w: 1980, low52w: 1420.3 },
  { symbol: 'ITC', name: 'ITC Limited', ltp: 412.15, changePct: 0.56, dayHigh: 414, dayLow: 408.2, volume: 4_100_000, high52w: 460, low52w: 360.25 },
  { symbol: 'KOTAKBANK', name: 'Kotak Mahindra Bank', ltp: 2028.7, changePct: -1.12, dayHigh: 2046.3, dayLow: 2015.4, volume: 3_900_000, high52w: 2380, low52w: 1720.1 },
  { symbol: 'LT', name: 'Larsen & Toubro', ltp: 3612.45 },
  { symbol: 'HINDUNILVR', name: 'Hindustan Unilever', ltp: 2451.3 },
  { symbol: 'AXISBANK', name: 'Axis Bank', ltp: 1182.6 },
  { symbol: 'ASIANPAINT', name: 'Asian Paints', ltp: 2903.15 },
  { symbol: 'MARUTI', name: 'Maruti Suzuki India', ltp: 12520.5 },
  { symbol: 'SUNPHARMA', name: 'Sun Pharmaceutical', ltp: 1804.9 },
  { symbol: 'TITAN', name: 'Titan Company', ltp: 3398.25 },
  { symbol: 'BAJFINANCE', name: 'Bajaj Finance', ltp: 6952.4 },
  { symbol: 'ULTRACEMCO', name: 'UltraTech Cement', ltp: 11498.75 },
  { symbol: 'WIPRO', name: 'Wipro', ltp: 251.35 },
  { symbol: 'NESTLEIND', name: 'Nestle India', ltp: 1203.6 },
  { symbol: 'HCLTECH', name: 'HCL Technologies', ltp: 1651.2 },
  { symbol: 'TECHM', name: 'Tech Mahindra', ltp: 1498.85 },
  { symbol: 'POWERGRID', name: 'Power Grid Corporation', ltp: 291.4 },
  { symbol: 'NTPC', name: 'NTPC', ltp: 341.75 },
  { symbol: 'ONGC', name: 'Oil & Natural Gas Corp', ltp: 244.9 },
  { symbol: 'TATAMOTORS', name: 'Tata Motors', ltp: 702.35 },
  { symbol: 'TATASTEEL', name: 'Tata Steel', ltp: 164.8 },
  { symbol: 'JSWSTEEL', name: 'JSW Steel', ltp: 1049.55 },
  { symbol: 'ADANIENT', name: 'Adani Enterprises', ltp: 2398.1 },
  { symbol: 'ADANIPORTS', name: 'Adani Ports & SEZ', ltp: 1401.7 },
  { symbol: 'COALINDIA', name: 'Coal India', ltp: 384.65 },
  { symbol: 'BAJAJFINSV', name: 'Bajaj Finserv', ltp: 2003.45 },
  { symbol: 'HDFCLIFE', name: 'HDFC Life Insurance', ltp: 761.2 },
  { symbol: 'SBILIFE', name: 'SBI Life Insurance', ltp: 1798.3 },
  { symbol: 'GRASIM', name: 'Grasim Industries', ltp: 2749.95 },
  { symbol: 'CIPLA', name: 'Cipla', ltp: 1502.4 },
  { symbol: 'DRREDDY', name: "Dr. Reddy's Laboratories", ltp: 1251.15 },
  { symbol: 'DIVISLAB', name: "Divi's Laboratories", ltp: 6098.6 },
  { symbol: 'EICHERMOT', name: 'Eicher Motors', ltp: 6903.25 },
  { symbol: 'HEROMOTOCO', name: 'Hero MotoCorp', ltp: 5401.8 },
  { symbol: 'BRITANNIA', name: 'Britannia Industries', ltp: 5799.35 },
  { symbol: 'APOLLOHOSP', name: 'Apollo Hospitals', ltp: 7402.1 },
  { symbol: 'BPCL', name: 'Bharat Petroleum', ltp: 339.85 },
  { symbol: 'INDUSINDBK', name: 'IndusInd Bank', ltp: 781.45 },
  { symbol: 'M&M', name: 'Mahindra & Mahindra', ltp: 3502.7 },
  { symbol: 'TATACONSUM', name: 'Tata Consumer Products', ltp: 1148.9 },
  { symbol: 'SHRIRAMFIN', name: 'Shriram Finance', ltp: 698.55 },
  { symbol: 'HINDALCO', name: 'Hindalco Industries', ltp: 779.4 },
  { symbol: 'TRENT', name: 'Trent', ltp: 4701.65 },
  { symbol: 'BEL', name: 'Bharat Electronics', ltp: 409.3 },
];

/** Returns exactly `count` seeds: the curated list first, then synthetic ones. */
export function buildSeeds(count: number, rng: () => number = Math.random): InstrumentSeed[] {
  const seeds = SEED_INSTRUMENTS.slice(0, count);
  for (let i = seeds.length + 1; seeds.length < count; i++) {
    const id = String(i).padStart(3, '0');
    seeds.push({
      symbol: `SYM${id}`,
      name: `Simulated Company ${id}`,
      ltp: 50 + rng() * 4950,
    });
  }
  return seeds;
}
