import { BadRequestException, Body, Controller, Get, Patch } from '@nestjs/common';
import { MarketService, type SimulationSettings } from './market.service';

/**
 * REST endpoints to inspect and tune the simulation at runtime, e.g.
 *   curl -X PATCH localhost:3000/api/simulation -H 'content-type: application/json' \
 *        -d '{"intervalMs":100,"updateRatio":0.8}'
 */
@Controller('simulation')
export class SimulationController {
  constructor(private readonly market: MarketService) {}

  @Get()
  get(): SimulationSettings & { instruments: number; ticks: number } {
    return {
      ...this.market.getSettings(),
      instruments: this.market.getInstruments().length,
      ticks: this.market.getTickCount(),
    };
  }

  @Patch()
  update(@Body() body: unknown): SimulationSettings {
    return this.market.updateSettings(parseSettings(body));
  }
}

const LIMITS: Record<keyof SimulationSettings, [number, number]> = {
  intervalMs: [50, 60_000],
  updateRatio: [0.01, 1],
  volatility: [0.0001, 0.05],
};

function parseSettings(body: unknown): Partial<SimulationSettings> {
  if (typeof body !== 'object' || body === null) throw new BadRequestException('Expected a JSON object');
  const out: Partial<SimulationSettings> = {};
  for (const [key, [min, max]] of Object.entries(LIMITS) as [keyof SimulationSettings, [number, number]][]) {
    const value = (body as Record<string, unknown>)[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      throw new BadRequestException(`${key} must be a number in [${min}, ${max}]`);
    }
    out[key] = key === 'intervalMs' ? Math.round(value) : value;
  }
  if (Object.keys(out).length === 0) {
    throw new BadRequestException(`Provide at least one of: ${Object.keys(LIMITS).join(', ')}`);
  }
  return out;
}
