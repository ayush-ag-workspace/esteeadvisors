import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import type { Instrument, Quote, QuotePatch } from '@mw/shared';
import { AppConfig } from '../config/app-config';
import { buildSeeds } from './instruments';
import { createSimState, type Rng, type SimState, stepSimState } from './price-model';

/** Changes produced by one tick: symbol -> changed fields only. */
export type TickChanges = ReadonlyMap<string, QuotePatch>;
export type TickListener = (ts: number, changes: TickChanges) => void;

/** Optional DI token to inject a deterministic random number generator (tests). */
export const RNG = Symbol('RNG');

export interface SimulationSettings {
  intervalMs: number;
  updateRatio: number;
  volatility: number;
}

/**
 * The source of truth for market data.
 *
 * Holds the state of all N instruments and runs the tick loop. On each tick a
 * random subset of instruments (`updateRatio`) trades, and listeners get only
 * what changed. This service knows nothing about WebSockets or clients, so a
 * real exchange feed could replace it behind the same `onTick` interface.
 */
@Injectable()
export class MarketService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MarketService.name);
  private readonly states = new Map<string, SimState>();
  private readonly history = new Map<string, number[]>();
  private readonly listeners = new Set<TickListener>();
  private readonly instruments: Instrument[];
  private settings: SimulationSettings;
  private timer: NodeJS.Timeout | null = null;
  private nextTickAt = 0;
  private tickCount = 0;
  private readonly rng: Rng;

  constructor(
    private readonly config: AppConfig,
    @Optional() @Inject(RNG) rng?: Rng,
  ) {
    this.rng = rng ?? Math.random;
    this.settings = {
      intervalMs: config.tickIntervalMs,
      updateRatio: config.updateRatio,
      volatility: config.volatility,
    };
    const seeds = buildSeeds(config.stockCount, this.rng);
    this.instruments = seeds.map(({ symbol, name }) => ({ symbol, name }));
    for (const seed of seeds) {
      const state = createSimState(seed, this.rng);
      this.states.set(seed.symbol, state);
      this.history.set(seed.symbol, this.seedHistory(state.quote));
    }
  }

  onModuleInit(): void {
    this.start();
    this.logger.log(
      `Simulating ${this.instruments.length} instruments every ${this.settings.intervalMs}ms ` +
        `(update ratio ${this.settings.updateRatio})`,
    );
  }

  onModuleDestroy(): void {
    this.stop();
  }

  // --- queries ---------------------------------------------------------------

  getInstruments(): readonly Instrument[] {
    return this.instruments;
  }

  has(symbol: string): boolean {
    return this.states.has(symbol);
  }

  /** Copies of the current quotes for the given symbols (unknown symbols are skipped). */
  getQuotes(symbols: Iterable<string>): Quote[] {
    const out: Quote[] = [];
    for (const symbol of symbols) {
      const state = this.states.get(symbol);
      if (state) out.push({ ...state.quote });
    }
    return out;
  }

  getHistory(symbols: Iterable<string>): Record<string, number[]> {
    const out: Record<string, number[]> = {};
    for (const symbol of symbols) {
      const points = this.history.get(symbol);
      if (points) out[symbol] = [...points];
    }
    return out;
  }

  getSettings(): SimulationSettings {
    return { ...this.settings };
  }

  getTickCount(): number {
    return this.tickCount;
  }

  // --- control ---------------------------------------------------------------

  onTick(listener: TickListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Changes simulation parameters while running; a new interval applies from the next tick. */
  updateSettings(patch: Partial<SimulationSettings>): SimulationSettings {
    this.settings = { ...this.settings, ...patch };
    if (patch.intervalMs !== undefined && this.timer) {
      this.stop();
      this.start();
    }
    this.logger.log(`Simulation settings: ${JSON.stringify(this.settings)}`);
    return this.getSettings();
  }

  start(): void {
    if (this.timer) return;
    this.nextTickAt = Date.now() + this.settings.intervalMs;
    this.schedule();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Runs one simulation step. Public so tests can drive ticks deterministically. */
  tick(now: number = Date.now()): TickChanges {
    const { updateRatio, volatility } = this.settings;
    const changes = new Map<string, QuotePatch>();

    for (const [symbol, state] of this.states) {
      if (this.rng() >= updateRatio) continue;
      const patch = stepSimState(state, volatility, this.rng);
      if (patch.ltp !== undefined) this.pushHistory(symbol, patch.ltp);
      changes.set(symbol, patch);
    }

    this.tickCount++;
    for (const listener of this.listeners) {
      try {
        listener(now, changes);
      } catch (err) {
        this.logger.error('Tick listener failed', err as Error);
      }
    }
    return changes;
  }

  // --- internals -------------------------------------------------------------

  /** Self-correcting timer: each tick is scheduled against a fixed timeline, so lateness doesn't accumulate. */
  private schedule(): void {
    const delay = Math.max(0, this.nextTickAt - Date.now());
    this.timer = setTimeout(() => {
      try {
        this.tick();
      } catch (err) {
        // Never let one bad tick stop the market: log it and keep the loop going.
        this.logger.error('Simulation tick failed', err as Error);
      }
      this.nextTickAt += this.settings.intervalMs;
      // If we fell far behind (e.g. the process was paused), skip ahead instead of bursting.
      if (this.nextTickAt < Date.now()) this.nextTickAt = Date.now() + this.settings.intervalMs;
      this.schedule();
    }, delay);
    this.timer.unref?.();
  }

  private pushHistory(symbol: string, ltp: number): void {
    const points = this.history.get(symbol)!;
    points.push(ltp);
    if (points.length > this.config.historySize) points.shift();
  }

  /**
   * Gives each instrument a believable recent trend so sparklines aren't empty
   * on first load: a random walk that ends exactly at the current price.
   */
  private seedHistory(quote: Quote): number[] {
    const size = this.config.historySize;
    const points = new Array<number>(size);
    let price = quote.ltp;
    points[size - 1] = price;
    for (let i = size - 2; i >= 0; i--) {
      price = Math.max(0.05, price * (1 - (this.rng() - 0.5) * this.settings.volatility * 4));
      points[i] = Math.round(price * 20) / 20;
    }
    return points;
  }
}
