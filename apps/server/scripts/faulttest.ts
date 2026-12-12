/**
 * Fault-injection test against a RUNNING server. It tries to break the server
 * the way a buggy or hostile client might, while an "observer" client checks
 * that normal users keep getting correct, uninterrupted data.
 *
 *   npm run faulttest -- --url ws://localhost:3000/ws
 *
 * For the slow-consumer scenario to exercise update merging, start the server
 * with a small buffer limit, e.g. MAX_BUFFERED_BYTES=16384 TICK_INTERVAL_MS=50.
 */
import type { Quote, ServerMessage } from '@mw/shared';
import { WebSocket } from 'ws';

const args = Object.fromEntries(
  process.argv.slice(2).flatMap((a, i, all) => (a.startsWith('--') ? [[a.slice(2), all[i + 1]]] : [])),
);
const URL = String(args.url ?? 'ws://localhost:3000/ws');
const HTTP = URL.replace(/^ws/, 'http').replace(/\/ws$/, '');

let failures = 0;
const check = (ok: boolean, name: string, detail = '') => {
  console.log(`${ok ? '  ✅' : '  ❌'} ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) failures++;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Client {
  ws: WebSocket;
  messages: ServerMessage[];
  closed: Promise<number>;
  instruments: () => string[];
}

async function connect(): Promise<Client> {
  const ws = new WebSocket(URL);
  const messages: ServerMessage[] = [];
  ws.on('message', (raw) => messages.push(JSON.parse(raw.toString())));
  ws.on('error', () => {});
  const closed = new Promise<number>((r) => ws.once('close', (code) => r(code)));
  await new Promise<void>((resolve, reject) => ws.once('open', () => resolve()).once('error', reject));
  for (let i = 0; i < 100 && !messages.some((m) => m.type === 'instruments'); i++) await sleep(10);
  return {
    ws,
    messages,
    closed,
    instruments: () => {
      const m = messages.find((x) => x.type === 'instruments');
      return m && m.type === 'instruments' ? m.items.map((i) => i.symbol) : [];
    },
  };
}

const send = (c: Client, payload: unknown) => c.ws.send(typeof payload === 'string' ? payload : JSON.stringify(payload));
const errors = (c: Client) => c.messages.filter((m) => m.type === 'error').map((m) => (m.type === 'error' ? m.message : ''));
const health = () => fetch(`${HTTP}/api/health`).then((r) => r.json() as Promise<Record<string, number | string>>);

async function main() {
  console.log(`Fault-injection test → ${URL}\n`);

  // A well-behaved observer that must be unaffected by everything below.
  const observer = await connect();
  const watched = observer.instruments().slice(0, 5);
  send(observer, { event: 'subscribe', data: { symbols: watched } });
  const state = new Map<string, Quote>();
  let observerViolations = 0;
  observer.ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString()) as ServerMessage;
    if (m.type === 'snapshot') m.quotes.forEach((q) => state.set(q.symbol, { ...q }));
    if (m.type === 'delta') {
      for (const [symbol, patch] of Object.entries(m.quotes)) {
        if (!watched.includes(symbol)) observerViolations++;
        const q = state.get(symbol);
        if (q) Object.assign(q, patch);
      }
    }
  });

  console.log('1. Malformed and hostile messages');
  const bad = await connect();
  const junk: unknown[] = [
    'not json', '', '{', 'null', '[]', '42', '"str"',
    { event: 'subscribe' },
    { event: 'subscribe', data: null },
    { event: 'subscribe', data: { symbols: 'RELIANCE' } },
    { event: 'subscribe', data: { symbols: [1, 2, { a: 1 }] } },
    { event: 'subscribe', data: { symbols: ['__proto__', 'constructor', 'NOPE'] } },
    { event: 'subscribe', data: { symbols: ['X'.repeat(5000)] } },
    { event: 'unsubscribe', data: { symbols: ['NEVER_SUBSCRIBED'] } },
    { event: 'drop_tables', data: {} },
    { event: '__proto__', data: {} },
    { data: { symbols: ['TCS'] } },
  ];
  for (const j of junk) send(bad, j);
  await sleep(300);
  check(bad.ws.readyState === WebSocket.OPEN, 'connection stays open after junk input');
  check(errors(bad).length >= 5, 'invalid requests get error replies', `${errors(bad).length} errors`);
  check(!bad.messages.some((m) => m.type === 'snapshot'), 'no data leaked for invalid symbols');
  send(bad, { event: 'subscribe', data: { symbols: ['TCS'] } });
  await sleep(200);
  check(bad.messages.some((m) => m.type === 'snapshot' && m.quotes[0]?.symbol === 'TCS'), 'still works normally afterwards');

  console.log('\n2. Oversized frame (> 16 KB)');
  const big = await connect();
  send(big, { event: 'subscribe', data: { symbols: Array.from({ length: 5000 }, (_, i) => `S${i}`) } });
  const code = await Promise.race([big.closed, sleep(2000).then(() => -1)]);
  check(code === 1009, 'oversized frame closes only that socket (1009 Message Too Big)', `close code ${code}`);

  console.log('\n3. Subscription limit');
  const greedy = await connect();
  const all = greedy.instruments();
  send(greedy, { event: 'subscribe', data: { symbols: all.slice(0, 350) } });
  await sleep(300);
  const snap = greedy.messages.find((m) => m.type === 'snapshot');
  const got = snap && snap.type === 'snapshot' ? snap.quotes.length : 0;
  check(got <= 200 && got > 0, 'per-client cap enforced', `${got} symbols granted`);
  check(errors(greedy).some((e) => e.includes('limit')), 'client told about the limit');

  console.log('\n4. Control-message flood (resync spam)');
  const flood = await connect();
  send(flood, { event: 'subscribe', data: { symbols: all.slice(0, 50) } });
  await sleep(100);
  for (let i = 0; i < 500; i++) send(flood, { event: 'resync' });
  await sleep(500);
  const snapshots = flood.messages.filter((m) => m.type === 'snapshot').length;
  check(snapshots <= 40, 'flood is rate-limited', `${snapshots} snapshots for 500 requests`);
  check(flood.ws.readyState === WebSocket.OPEN, 'flooding client is throttled, not crashed');

  console.log('\n5. Subscribe/unsubscribe churn: final state is consistent');
  const churn = await connect();
  for (let i = 0; i < 25; i++) {
    send(churn, { event: 'subscribe', data: { symbols: [all[i % 10]] } });
    send(churn, { event: 'unsubscribe', data: { symbols: [all[(i + 3) % 10]] } });
  }
  await sleep(1500);
  const finalSet = new Set<string>();
  for (let i = 0; i < 25; i++) {
    finalSet.add(all[i % 10]);
    finalSet.delete(all[(i + 3) % 10]);
  }
  const lateDeltas = churn.messages.filter((m) => m.type === 'delta').slice(-5);
  const leaked = lateDeltas.flatMap((m) => (m.type === 'delta' ? Object.keys(m.quotes) : [])).filter((s) => !finalSet.has(s));
  check(leaked.length === 0, 'after churn, only the final selection streams', `final=${[...finalSet].join(',')}`);

  console.log('\n6. Slow consumer (stops reading) → its updates are merged, nobody else is affected');
  const slow = await connect();
  send(slow, { event: 'subscribe', data: { symbols: all.slice(0, 200) } });
  await sleep(200);
  (slow.ws as unknown as { _socket: { pause(): void } })._socket.pause();
  const before = (await health()).conflatedDeliveries as number;
  const obsBefore = observer.messages.length;
  // The OS socket buffers absorb a few MB first, so wait until the server-side buffer really fills.
  let after = before;
  for (let waited = 0; waited < 30_000 && after === before; waited += 1000) {
    await sleep(1000);
    after = (await health()).conflatedDeliveries as number;
  }
  check(after > before, 'server merges updates for the congested client', `${after - before} merged deliveries`);
  check(observer.messages.length - obsBefore > 20, 'observer keeps streaming meanwhile', `${observer.messages.length - obsBefore} msgs meanwhile`);
  slow.ws.terminate();

  console.log('\n7. Abrupt disconnects (no close handshake)');
  const h0 = await health();
  const victims = await Promise.all(Array.from({ length: 20 }, () => connect()));
  victims.forEach((v) => send(v, { event: 'subscribe', data: { symbols: all.slice(0, 20) } }));
  await sleep(300);
  victims.forEach((v) => v.ws.terminate());
  await sleep(500);
  const h1 = await health();
  check(h1.clients === h0.clients, 'all terminated sockets cleaned up', `clients ${h0.clients} → ${h1.clients}`);

  console.log('\n8. Observer integrity');
  check(observerViolations === 0, 'observer never received another client’s symbols');
  let consistent = true;
  for (const q of state.values()) {
    if (!(q.dayLow <= q.ltp && q.ltp <= q.dayHigh && q.low52w <= q.dayLow && q.dayHigh <= q.high52w && q.bid < q.ask)) consistent = false;
    if (Math.abs(q.change - (q.ltp - q.prevClose)) > 0.011) consistent = false;
  }
  check(consistent && state.size === watched.length, 'observer’s reconstructed quotes are internally consistent');
  const hEnd = await health();
  check(hEnd.status === 'ok', 'server healthy at the end', `memory ${hEnd.memoryMb} MB, rate-limited ${hEnd.rateLimited}`);

  [observer, bad, greedy, flood, churn].forEach((c) => c.ws.close());
  console.log(failures === 0 ? '\nALL FAULT TESTS PASSED ✅' : `\n${failures} FAULT TEST(S) FAILED ❌`);
  setTimeout(() => process.exit(failures ? 1 : 0), 200);
}

void main();
