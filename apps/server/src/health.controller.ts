import { Controller, Get } from '@nestjs/common';
import { MarketService } from './market/market.service';
import { MarketGateway, type StreamStats } from './stream/market.gateway';

@Controller('health')
export class HealthController {
  constructor(
    private readonly market: MarketService,
    private readonly gateway: MarketGateway,
  ) {}

  /** Liveness plus streaming stats; the load test prints this. */
  @Get()
  get(): { status: 'ok'; uptimeSec: number; instruments: number; ticks: number; memoryMb: number } & StreamStats {
    return {
      status: 'ok',
      uptimeSec: Math.round(process.uptime()),
      instruments: this.market.getInstruments().length,
      ticks: this.market.getTickCount(),
      memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      ...this.gateway.getStats(),
    };
  }
}
