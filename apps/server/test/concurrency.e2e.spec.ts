import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { WsAdapter } from '@nestjs/platform-ws';
import type { ServerMessage } from '@mw/shared';
import type { AddressInfo } from 'net';
import { WebSocket } from 'ws';
import { AppModule } from '../src/app.module';
import { AppConfig } from '../src/config/app-config';

const CLIENTS = 50;

describe(`${CLIENTS} concurrent clients`, () => {
  let app: INestApplication;
  let url: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AppConfig)
      .useValue(new AppConfig({ TICK_INTERVAL_MS: '50', UPDATE_RATIO: '0.5' }))
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    app.useWebSocketAdapter(new WsAdapter(app));
    await app.listen(0);
    url = `ws://localhost:${(app.getHttpServer().address() as AddressInfo).port}/ws`;
  });

  afterAll(async () => {
    await app.close();
  });

  it('streams each client only the symbols it selected', async () => {
    const clients = await Promise.all(
      Array.from({ length: CLIENTS }, async (_, i) => {
        const ws = new WebSocket(url);
        const received: ServerMessage[] = [];
        ws.on('message', (raw) => received.push(JSON.parse(raw.toString())));
        await new Promise((resolve, reject) => ws.once('open', resolve).once('error', reject));
        return { ws, received, index: i };
      }),
    );

    // Wait for the instrument list, then give each client a different slice of it.
    await waitFor(() => clients.every((c) => c.received.some((m) => m.type === 'instruments')));
    const instruments = (clients[0].received.find((m) => m.type === 'instruments') as Extract<ServerMessage, { type: 'instruments' }>).items;
    const selections = clients.map(({ index }) => {
      const picks = new Set<string>();
      for (let k = 0; k < 5; k++) picks.add(instruments[(index * 3 + k * 7) % instruments.length].symbol);
      return [...picks];
    });
    clients.forEach((c, i) => c.ws.send(JSON.stringify({ event: 'subscribe', data: { symbols: selections[i] } })));

    // Half the clients drop one symbol part-way through; that must not affect anyone else.
    await new Promise((r) => setTimeout(r, 400));
    const dropped = new Map<number, { symbol: string; at: number }>();
    clients.forEach((c, i) => {
      if (i % 2 === 0) {
        const symbol = selections[i][0];
        c.ws.send(JSON.stringify({ event: 'unsubscribe', data: { symbols: [symbol] } }));
        dropped.set(i, { symbol, at: c.received.length });
      }
    });
    await new Promise((r) => setTimeout(r, 800));

    const server = await fetchHealth(url);
    expect(server.clients).toBe(CLIENTS);

    clients.forEach((c, i) => {
      const allowed = new Set(selections[i]);
      const deltas = c.received.filter((m) => m.type === 'delta');
      expect(deltas.length).toBeGreaterThan(3);

      const snapshot = c.received.find((m) => m.type === 'snapshot');
      expect(snapshot && snapshot.type === 'snapshot' && snapshot.quotes.map((q) => q.symbol).sort()).toEqual([...allowed].sort());

      c.received.forEach((m, idx) => {
        if (m.type !== 'delta') return;
        for (const symbol of Object.keys(m.quotes)) {
          expect(allowed.has(symbol)).toBe(true);
          const drop = dropped.get(i);
          // Allow a couple of in-flight frames right after the unsubscribe was sent.
          if (drop && symbol === drop.symbol) expect(idx).toBeLessThan(drop.at + 3);
        }
      });
    });

    clients.forEach((c) => c.ws.close());
  });
});

async function waitFor(check: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
}

async function fetchHealth(wsUrl: string): Promise<{ clients: number }> {
  const res = await fetch(wsUrl.replace('ws://', 'http://').replace('/ws', '/api/health'));
  return res.json() as Promise<{ clients: number }>;
}
