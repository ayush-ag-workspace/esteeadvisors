import { Module } from '@nestjs/common';
import { AppConfig } from './config/app-config';
import { HealthController } from './health.controller';
import { MarketService } from './market/market.service';
import { SimulationController } from './market/simulation.controller';
import { MarketGateway } from './stream/market.gateway';

@Module({
  controllers: [HealthController, SimulationController],
  providers: [{ provide: AppConfig, useFactory: () => new AppConfig() }, MarketService, MarketGateway],
})
export class AppModule {}
