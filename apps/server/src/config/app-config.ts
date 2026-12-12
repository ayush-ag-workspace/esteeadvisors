/**
 * Runtime configuration, read once from environment variables at startup.
 * Every value has a sensible default, so `npm run dev` works with no setup.
 * The tick interval and update ratio can also be changed while running via
 * PATCH /api/simulation (see SimulationController).
 */
export class AppConfig {
  /** HTTP + WebSocket port. */
  readonly port: number;
  /** Number of simulated instruments (N). */
  readonly stockCount: number;
  /** Milliseconds between simulation ticks. */
  readonly tickIntervalMs: number;
  /** Fraction (0..1] of instruments that change on each tick. */
  readonly updateRatio: number;
  /** Per-tick price volatility (standard deviation of the relative move). */
  readonly volatility: number;
  /** Maximum symbols a single client may subscribe to. */
  readonly maxSymbolsPerClient: number;
  /** Number of recent LTP points kept per symbol for the trend sparkline. */
  readonly historySize: number;
  /** A client whose socket buffer exceeds this has its updates conflated. */
  readonly maxBufferedBytes: number;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.port = int(env.PORT, 3000, 1, 65535);
    this.stockCount = int(env.STOCK_COUNT, 50, 1, 10_000);
    this.tickIntervalMs = int(env.TICK_INTERVAL_MS, 500, 50, 60_000);
    this.updateRatio = num(env.UPDATE_RATIO, 0.4, 0.01, 1);
    this.volatility = num(env.VOLATILITY, 0.0015, 0.0001, 0.05);
    this.maxSymbolsPerClient = int(env.MAX_SYMBOLS_PER_CLIENT, 200, 1, 10_000);
    this.historySize = int(env.HISTORY_SIZE, 40, 2, 500);
    this.maxBufferedBytes = int(env.MAX_BUFFERED_BYTES, 1_000_000, 1024, 100_000_000);
  }
}

function num(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`Invalid config value "${raw}": expected a number in [${min}, ${max}]`);
  }
  return value;
}

function int(raw: string | undefined, fallback: number, min: number, max: number): number {
  const value = num(raw, fallback, min, max);
  if (!Number.isInteger(value)) throw new Error(`Invalid config value "${raw}": expected an integer`);
  return value;
}
