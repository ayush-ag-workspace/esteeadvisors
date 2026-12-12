import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { WsAdapter } from '@nestjs/platform-ws';
import { AppModule } from './app.module';
import { AppConfig } from './config/app-config';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { cors: true });
  app.setGlobalPrefix('api');
  app.useWebSocketAdapter(new WsAdapter(app));
  app.enableShutdownHooks();

  const { port } = app.get(AppConfig);
  await app.listen(port);
  Logger.log(`HTTP  http://localhost:${port}/api/health`, 'Bootstrap');
  Logger.log(`WS    ws://localhost:${port}/ws`, 'Bootstrap');
}

bootstrap().catch((err: unknown) => {
  Logger.error(`Failed to start: ${(err as Error)?.message ?? err}`, (err as Error)?.stack, 'Bootstrap');
  process.exit(1);
});
