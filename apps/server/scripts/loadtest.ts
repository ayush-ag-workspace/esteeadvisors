/**
 * Load test: opens N concurrent WebSocket clients against a running server.
 * Each client watches its own random set of symbols and keeps changing it.
 *
 *   npm run loadtest -- --clients 50 --duration 30
 *   npm run loadtest -- --clients 500 --symbols 20 --url ws://localhost:3000/ws
 *
 * Reports throughput, end-to-end latency (server tick timestamp -> client
 * receipt, same machine), and ISOLATION VIOLATIONS: updates a client received
 * for a symbol it had not subscribed to. This must be 0.
 */
import type { Instrument, ServerMessage } from '@mw/shared';
import { WebSocket } from 'ws';

const args = parseArgs(process.argv.slice(2));
const URL = String(args.url ?? 'ws://localhost:3000/ws');
const CLIENTS = Number(args.clients ?? 50);
const DURATION_S = Number(args.duration ?? 20);
const SYMBOLS_PER_CLIENT = Number(args.symbols ?? 10);
const RESHUFFLE_MS = Number(args.reshuffle ?? 3000);
/** Updates for a just-removed symbol may already be in flight; allow this grace period. */
const UNSUB_GRACE_MS = 1000;

interface ClientStats {
  connected: boolean;
  messages: number;
  updates: number;
  snapshots: number;
  violations: number;
  errors: number;
}

const latencies: number[] = [];
const allStats: ClientStats[] = [];

async function runClient(index: number): Promise<{ stop: () => void }> {
  const stats: ClientStats = { connected: false, messages: 0, updates: 0, snapshots: 0, violations: 0, errors: 0 };
  allStats.push(stats);
  const ws = new WebSocket(URL);
  const subscribed = new Set<string>();
  const removedAt = new Map<string, number>();
  let instruments: Instrument[] = [];
  let reshuffleTimer: NodeJS.Timeout | undefined;

  const send = (event: 'subscribe' | 'unsubscribe', symbols: string[]) => {
    if (ws.readyState === WebSocket.OPEN && symbols.length) ws.send(JSON.stringify({ event, data: { symbols } }));
  };

  ws.on('message', (raw) => {
    stats.messages++;
    const msg = JSON.parse(raw.toString()) as ServerMessage;
    switch (msg.type) {
      case 'instruments': {
        instruments = msg.items;
        const picks = sample(instruments, SYMBOLS_PER_CLIENT).map((i) => i.symbol);
        picks.forEach((s) => subscribed.add(s));
        send('subscribe', picks);
        // Every few seconds, swap one symbol for another, the way a user would.
        reshuffleTimer = setInterval(() => {
          const [out] = sample([...subscribed], 1);
          const candidates = instruments.filter((i) => !subscribed.has(i.symbol));
          const [incoming] = sample(candidates, 1);
          if (!out || !incoming) return;
          subscribed.delete(out);
          removedAt.set(out, Date.now());
          send('unsubscribe', [out]);
          subscribed.add(incoming.symbol);
          send('subscribe', [incoming.symbol]);
        }, RESHUFFLE_MS + Math.random() * 1000);
        break;
      }
      case 'snapshot':
        stats.snapshots++;
        break;
      case 'delta': {
        latencies.push(Date.now() - msg.ts);
        for (const symbol of Object.keys(msg.quotes)) {
          stats.updates++;
          if (subscribed.has(symbol)) continue;
          const removed = removedAt.get(symbol);
          if (removed === undefined || Date.now() - removed > UNSUB_GRACE_MS) stats.violations++;
        }
        break;
      }
      case 'error':
        stats.errors++;
        break;
    }
  });
  ws.on('error', () => stats.errors++);

  await new Promise<void>((resolve) => {
    ws.once('open', () => {
      stats.connected = true;
      resolve();
    });
    ws.once('error', () => resolve());
  });

  return {
    stop: () => {
      clearInterval(reshuffleTimer);
      ws.close();
    },
  };
}

async function main(): Promise<void> {
  console.log(`Load test: ${CLIENTS} clients × ${SYMBOLS_PER_CLIENT} symbols for ${DURATION_S}s → ${URL}\n`);
  const t0 = Date.now();
  const clients = await Promise.all(Array.from({ length: CLIENTS }, (_, i) => runClient(i)));
  const connected = allStats.filter((s) => s.connected).length;
  console.log(`Connected ${connected}/${CLIENTS} clients in ${Date.now() - t0}ms`);

  let lastUpdates = 0;
  const progress = setInterval(() => {
    const updates = sum(allStats.map((s) => s.updates));
    process.stdout.write(`  ${String(Math.round((Date.now() - t0) / 1000)).padStart(3)}s  updates/s: ${updates - lastUpdates}\n`);
    lastUpdates = updates;
  }, 1000);

  await new Promise((r) => setTimeout(r, DURATION_S * 1000));
  clearInterval(progress);

  const health = await fetch(URL.replace(/^ws/, 'http').replace(/\/ws$/, '/api/health'))
    .then((r) => r.json())
    .catch(() => null);
  clients.forEach((c) => c.stop());

  const messages = sum(allStats.map((s) => s.messages));
  const updates = sum(allStats.map((s) => s.updates));
  const violations = sum(allStats.map((s) => s.violations));
  const errors = sum(allStats.map((s) => s.errors));
  const starved = allStats.filter((s) => s.connected && s.updates === 0).length;
  latencies.sort((a, b) => a - b);

  console.log('\n──────── Results ────────');
  console.table({
    'clients connected': `${connected} / ${CLIENTS}`,
    'clients with no updates': starved,
    'messages received': messages,
    'symbol updates received': updates,
    'updates / second': Math.round(updates / DURATION_S),
    'latency p50 (ms)': pct(latencies, 50),
    'latency p95 (ms)': pct(latencies, 95),
    'latency p99 (ms)': pct(latencies, 99),
    'latency max (ms)': latencies.at(-1) ?? 0,
    'isolation violations': violations,
    errors,
  });
  if (health) console.log('Server /api/health at end of run:', health);

  const ok = connected === CLIENTS && violations === 0 && starved === 0;
  console.log(ok ? '\nPASS ✅' : '\nFAIL ❌');
  setTimeout(() => process.exit(ok ? 0 : 1), 200);
}

// --- helpers -----------------------------------------------------------------

function sample<T>(items: T[], n: number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, n);
}

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

function pct(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[i + 1] ?? 'true';
  }
  return out;
}

void main();
