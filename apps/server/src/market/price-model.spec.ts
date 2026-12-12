import { SEED_INSTRUMENTS, buildSeeds } from './instruments';
import { TICK_SIZE, createSimState, stepSimState } from './price-model';

/** Small deterministic PRNG (mulberry32) so failures are reproducible. */
function seeded(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const isTickMultiple = (p: number) => Math.abs(Math.round(p / TICK_SIZE) * TICK_SIZE - p) < 1e-9;

describe('price model', () => {
  it('reproduces the reference rows on start-up', () => {
    const rel = createSimState(SEED_INSTRUMENTS[0], seeded(1)).quote;
    expect(rel).toMatchObject({ symbol: 'RELIANCE', ltp: 1425.6, changePct: 2.35, dayHigh: 1430, dayLow: 1398.2, high52w: 1620, low52w: 1210.3 });
  });

  it('keeps every quote internally consistent over many ticks', () => {
    const rng = seeded(42);
    const states = buildSeeds(60, rng).map((s) => createSimState(s, rng));
    for (let i = 0; i < 300; i++) {
      for (const state of states) {
        const prevVolume = state.quote.volume;
        const patch = stepSimState(state, 0.003, rng);
        const q = state.quote;

        expect(Object.keys(patch).length).toBeGreaterThan(0);
        for (const p of [q.ltp, q.dayHigh, q.dayLow, q.bid, q.ask, q.high52w, q.low52w, q.prevClose]) {
          expect(isTickMultiple(p)).toBe(true);
        }
        expect(q.low52w).toBeLessThanOrEqual(q.dayLow);
        expect(q.dayLow).toBeLessThanOrEqual(q.ltp);
        expect(q.ltp).toBeLessThanOrEqual(q.dayHigh);
        expect(q.dayHigh).toBeLessThanOrEqual(q.high52w);
        expect(q.bid).toBeLessThan(q.ask);
        expect(q.bid).toBeLessThanOrEqual(q.ltp);
        expect(q.ask).toBeGreaterThanOrEqual(q.ltp);
        expect(q.volume).toBeGreaterThan(prevVolume);
        expect(q.change).toBeCloseTo(q.ltp - q.prevClose, 2);
        expect(q.changePct).toBeCloseTo(((q.ltp - q.prevClose) / q.prevClose) * 100, 1);
        expect(Math.abs(q.ltp / q.prevClose - 1)).toBeLessThanOrEqual(0.1 + 1e-6);
      }
    }
  });

  it('returns only the fields that changed', () => {
    const rng = seeded(7);
    const state = createSimState(SEED_INSTRUMENTS[1], rng);
    const before = { ...state.quote };
    const patch = stepSimState(state, 0.002, rng);
    for (const [field, value] of Object.entries(patch)) {
      expect(value).not.toBe(before[field as keyof typeof before]);
    }
    expect(patch).not.toHaveProperty('prevClose');
    expect(patch).not.toHaveProperty('open');
  });
});
