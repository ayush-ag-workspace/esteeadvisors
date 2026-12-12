# Real-Time Market Watch

A live market watch: a NestJS backend simulates stock prices and streams them over WebSockets to a React table. Each tick re-renders only the cells whose values changed.

| Desktop | Mobile | Mobile: stock picker |
|---|---|---|
| ![Desktop](docs/screenshots/desktop.png) | ![Mobile](docs/screenshots/mobile.png) | ![Picker](docs/screenshots/mobile-picker.png) |

**Stack:** React 19 + Vite + TypeScript (frontend) · NestJS 11 + `ws` + TypeScript (backend) · no table or UI-component libraries.

| The brief asks for… | Where to find it |
|---|---|
| Setup instructions | [§1 Setup](#1-setup) |
| Instructions to run the application locally | [§2 Running locally](#2-running-locally) |
| Architectural decisions | [§3 Architecture](#3-architecture) and [§4 Key technical decisions](#4-key-technical-decisions) |
| Assumptions | [§5 Assumptions](#5-assumptions) |
| Proof of the 50-user requirement and render efficiency | [§7 Verifying the requirements](#7-verifying-the-requirements) |

**Mandated technology, as required by the brief's "Important Note":**

| Requirement | How it's met |
|---|---|
| React + Vite frontend | React 19, built and served by Vite (`apps/web`) |
| NestJS backend | NestJS 11 (`apps/server`) |
| TypeScript | All 43 source files are `.ts`/`.tsx` with `strict` mode on; no JavaScript source |
| No table library | The table is hand-written `<table>`/`<colgroup>`/`<thead>`/`<tbody>` (`components/MarketTable`). No table, grid or UI-kit package exists anywhere in the web dependency tree; runtime dependencies are only `react`, `react-dom` and the Inter font. |
| WebSockets stream data into the table | NestJS `@WebSocketGateway` on `/ws` (raw `ws` via `WsAdapter`) → browser `WebSocket` → table cells. The web app makes no HTTP polling or `fetch` calls for market data. |

---

## 1. Setup

**Prerequisites:** Node.js **20 or newer** (built and tested on Node 24) and npm **10+**. Nothing else is needed: no database, Docker or global CLIs.

```bash
node -v            # should print v20.x or higher
cd <project-folder> # the folder containing this README
npm install        # installs every workspace: apps/server, apps/web, packages/shared
```

`npm install` may print two kinds of warning, and both are safe to ignore:
- **"install scripts not covered by allowScripts"** (`@parcel/watcher`, `esbuild`, `fsevents`): optional native helpers. The project builds and runs without them.
- **"N moderate severity vulnerabilities"**: all in development tools (Jest, Nest CLI), never in the running app. `ws`, the WebSocket library the server runs on, is pinned to the patched 8.23.x through `overrides` in the root `package.json`.

---

## 2. Running locally

### Option A: development mode (hot reload)

```bash
npm run dev
```

This starts the **API on http://localhost:3000** and the **web app on http://localhost:5173**. Open **http://localhost:5173**. Vite forwards `/api` and `/ws` to the API, so there's only one URL to remember.

### Option B: production build (what we measure performance on)

```bash
npm run build      # compiles the server and bundles the web app
npm start          # runs the compiled server + serves the built web app
```

Open **http://localhost:5173**; it's the same URL in both modes. Use this mode to judge smoothness, because React's development mode is several times slower.

### Check that it works
1. The header shows a **green "Live"** dot and a ticking clock.
2. Nine stocks (RELIANCE … KOTAKBANK) are listed and their prices update; changed prices briefly flash green or red.
3. `curl localhost:3000/api/health` returns `"status":"ok"` with `"clients":1` (your browser tab).

Stop everything with **Ctrl+C** in the terminal.

### On a phone
Run either mode, then open `http://<your-computer's-LAN-IP>:5173` on a phone on the same Wi-Fi. Vite prints this address as `Network:`. Allow Node through the macOS/Windows firewall if asked.

### Other commands

| Command | What it does |
|---|---|
| `npm test` | All automated tests: backend (Jest, incl. a 50-client test) + frontend (Vitest, incl. render-count tests) |
| `npm run typecheck` | Type-checks both apps |
| `npm run loadtest -- --clients 50` | Concurrency demo against a running server (see §7) |
| `npm run faulttest` | Tries to break a running server with bad input, floods, slow and dropped clients (see §7) |

### Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Browser says *"localhost refused to connect"* | The app isn't running, or you opened the wrong port. Start it with `npm run dev` or `npm start` and open **http://localhost:5173**. |
| `EADDRINUSE: address already in use :::3000` | Another copy of the server is still running. Stop it (Ctrl+C in its terminal), or run on another port: `PORT=3001 API_TARGET=http://localhost:3001 npm run dev`. |
| *"Found another Vite preview process for this project"* | An earlier `npm start` is still running. Stop it first. |
| Header stays on amber *"Connecting"/"Reconnecting"* | The API isn't reachable. Check the `[server]` lines in the terminal for an error; the page reconnects automatically once the API is back. |
| Want the default 9 stocks back | Your selection is saved in the browser. Use *Clear all*, or run `localStorage.clear()` in the browser console and reload. |

### Configuration (server environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | HTTP + WebSocket port |
| `STOCK_COUNT` | `50` | **N**, the number of simulated instruments (beyond 50, synthetic `SYM051…` are added) |
| `TICK_INTERVAL_MS` | `500` | Simulation tick interval |
| `UPDATE_RATIO` | `0.4` | Fraction of instruments that trade on each tick |
| `VOLATILITY` | `0.0015` | Per-tick price volatility |
| `MAX_SYMBOLS_PER_CLIENT` | `200` | Subscription cap per connection |
| `HISTORY_SIZE` | `40` | LTP points kept for the trend sparkline |
| `MAX_BUFFERED_BYTES` | `1000000` | Above this, a slow client's updates are merged (see §4.3) |

Example: `STOCK_COUNT=500 TICK_INTERVAL_MS=200 npm run dev`.

You can also change the interval **while the server is running**:

```bash
curl -X PATCH localhost:3000/api/simulation -H 'content-type: application/json' \
     -d '{"intervalMs": 100, "updateRatio": 0.8}'
curl localhost:3000/api/simulation   # current settings
curl localhost:3000/api/health       # clients, subscriptions, messages sent, merged deliveries, rate-limited requests, fan-out time
```

The frontend connects to `ws(s)://<same host>/ws` by default. Set `VITE_WS_URL` to point it elsewhere.

---

## 3. Architecture

```
┌──────────────────────── NestJS (apps/server) ────────────────────────┐
│                                                                      │
│  MarketService ──tick(changes)──▶ MarketGateway ──▶ one message per  │
│  • N instruments, random walk     • SubscriptionRegistry  client per │
│  • self-correcting timer            client → {symbols}    tick, with │
│  • emits only changed fields        symbol → {clients}    only that  │
│  • LTP history ring buffer        • backpressure merge    client's   │
│                                   • heartbeat + ping      symbols    │
│  REST: /api/health  /api/simulation                                  │
└───────────────────────────────────────┬──────────────────────────────┘
                                        │ WebSocket /ws (JSON)
┌───────────────────────────────────────▼──────── React (apps/web) ────┐
│  MarketSocket (outside React)                                        │
│   • reconnect with backoff, resubscribe, stale-connection watchdog   │
│   • selection change → sends only the subscribe/unsubscribe diff     │
│          │                                                           │
│          ▼                                                           │
│  QuoteStore: Map<symbol, Quote>, listeners keyed by "symbol+field",  │
│              notifications batched per requestAnimationFrame         │
│          │  useSyncExternalStore(symbol, field)                      │
│          ▼                                                           │
│  <MarketTable> ─▶ <MarketRow symbol> (memo, never re-renders)        │
│                     └▶ <LtpCell> <ChangePctCell> <TrendCell> …       │
│                        each subscribes to exactly what it shows      │
└──────────────────────────────────────────────────────────────────────┘
```

### Repository layout

```
packages/shared/src/index.ts      WebSocket protocol types (type-only, used by both apps)
apps/server/src/
  config/app-config.ts            validated env config
  market/instruments.ts           seed instruments (the 9 reference rows first)
  market/price-model.ts           pure simulation functions + invariants
  market/market.service.ts        state of N instruments, tick loop, onTick() listeners
  market/simulation.controller.ts GET/PATCH /api/simulation
  stream/subscription.registry.ts two-way client ↔ symbol index
  stream/market.gateway.ts        WebSocket gateway: subscriptions, fan-out, backpressure, heartbeat
  health.controller.ts            GET /api/health
apps/server/test/                 50-client end-to-end isolation test
apps/server/scripts/loadtest.ts   N-client load test
apps/web/src/
  data/quoteStore.ts              per-cell subscribable store (the core of the render strategy)
  data/marketSocket.ts            connection lifecycle + selection diffing
  data/stores.ts, hooks.ts        selection / connection / instruments stores and hooks
  components/MarketTable/         table, column config, cells, sorting
  components/MultiSelect/         generic accessible multi-select (popover / bottom sheet)
  components/StockPicker/         connects MultiSelect to the stores
  components/Header/              logo, live status, server clock, refresh
  styles/tokens.css               design tokens measured from the reference
docs/DESIGN.md                    requirement-by-requirement plan and traceability
docs/reference/                   the reference design taken from the brief
```

### Wire protocol

Client → server uses the NestJS `WsAdapter` envelope:

```json
{ "event": "subscribe",   "data": { "symbols": ["RELIANCE", "TCS"] } }
{ "event": "unsubscribe", "data": { "symbols": ["TCS"] } }
{ "event": "resync" }
```

Server → client:

```jsonc
{ "type": "instruments", "items": [{ "symbol": "RELIANCE", "name": "Reliance Industries" }, …], "intervalMs": 500, "ts": … }
{ "type": "snapshot", "ts": …, "quotes": [ /* full Quote rows */ ], "history": { "RELIANCE": [ … 40 LTPs ] } }
{ "type": "delta", "ts": …, "quotes": { "RELIANCE": { "ltp": 1422.4, "change": 29.55, "changePct": 2.12, "volume": 12504900, "bid": 1422.35, "ask": 1422.45 } } }
{ "type": "heartbeat", "ts": … }   // every second
{ "type": "error", "message": "…" }
```

---

## 4. Key technical decisions

### 4.1 Frontend: only changed cells re-render
- **External store + per-cell subscriptions.** Quotes live in `QuoteStore`, outside React. Each cell calls `useSyncExternalStore` for one `symbol + field` and reads a primitive value. A delta that changes `RELIANCE.ltp` wakes only the components showing `RELIANCE.ltp` (the LTP cell and its sparkline).
- **Rows and table don't re-render on ticks.** `MarketRow` is `memo`'d and receives only `symbol`. The table re-renders only when the selection or the row order changes. Adding or removing a stock mounts or unmounts one keyed row; the other rows are untouched.
- **Frame batching.** Data is applied as soon as it arrives, and notifications are flushed once per `requestAnimationFrame`. Ten ticks in one frame produce one render pass, and hidden tabs do no render work.
- **Skip re-renders that wouldn't change the screen.** Volume grows on every trade, but its cell selects the formatted `"12.5M"`, so it re-renders only when that text changes.
- **No layout thrash.** `table-layout: fixed` + `<colgroup>` + `tabular-nums` mean changing digits never reflow the table. The price flash uses the Web Animations API, and the sticky edge shadow is toggled with a class. Neither involves React state.
- **Live sorting** (LTP / Change %) re-checks the order **at most once per second**, and only if a quote changed. It produces a new order only if the order actually changed. Rows move by key without re-rendering their cells.
- **Proof:** `apps/web/src/components/MarketTable/MarketTable.test.tsx` counts renders per cell and checks, for example, that a delta to `AAA.ltp` re-renders exactly `["AAA:ltp", "AAA:trend"]`. Selection changes and sorting re-render no existing row. You can also see it live with React DevTools → *Highlight updates when components render*.

### 4.2 Table without a library
- A single scroll container scrolls both ways. The header row is `position: sticky; top: 0` and the first three columns (**Symbol, Company, LTP**) are `position: sticky` with cumulative `left` offsets taken from CSS variables. `border-collapse: separate` keeps borders on sticky cells.
- Header and rows are both generated from one declarative column list (`columns.tsx`); adding a column is a one-line change.

### 4.3 Backend: efficient, isolated distribution
- **Two-way index** (`client → symbols`, `symbol → clients`). Per tick, the gateway goes through the *changed* symbols and their subscribers to build **one batched message per client** containing only that client's symbols, and only the fields that changed. Symbols nobody watches cost nothing beyond the simulation.
- **Isolation:** each connection has its own subscription set. Subscribe and unsubscribe touch only that set, and validation (unknown symbols, per-client cap) is per connection.
- **Snapshot on subscribe:** a newly added symbol gets its full row and sparkline history straight away, before its next delta.
- **Backpressure:** if a socket's `bufferedAmount` exceeds the limit, that client's deltas are merged (latest value wins) and sent once it drains. A slow client can't grow server memory or delay other clients.
- **Defensive input handling:** client frames are capped at 16 KB (larger frames close only that socket). Each subscribe request is validated: an array of at most 400 strings of at most 32 characters each, all real symbols, and no more than 200 symbols per client. Control messages go through a per-client token bucket (burst 30, then 10/s), so spamming `resync` can't turn into a snapshot flood. Every rejection gets an error reply and the connection stays open.
- **Liveness:** a 1 s heartbeat (which also drives the header clock) and a 30 s ping/pong that terminates dead sockets. The client reconnects with exponential backoff and jitter, then re-subscribes.
- **Simulation:** a random walk with weak mean reversion, ₹0.05 tick size, and a ±10% circuit band. Day high/low and 52-week high/low change only when crossed. Volume is monotonic, Avg Price is the running VWAP, and bid < LTP < ask. These invariants are unit-tested over thousands of steps. The tick timer corrects itself so it doesn't drift.
- `MarketService` knows nothing about sockets. A real feed could replace it behind the same `onTick` interface.

### 4.4 Why these technologies
- **Raw `ws` (`@nestjs/platform-ws`) rather than Socket.IO:** the brief asks for WebSockets. We need no fallbacks or rooms, and the custom symbol index is both lighter and more precise than room broadcasts.
- **JSON deltas:** readable, easy to debug, and small (only changed fields). MessagePack/binary would be the next step for much larger fan-out.
- **NestJS 11:** stable CommonJS release with first-class Jest support. NestJS 12 is ESM-only, which complicates Jest testing for no benefit here.
- **CSS Modules + design tokens:** no runtime cost, and they made it straightforward to match the reference's measured values.
- **npm workspaces + a type-only shared package:** one `npm install`, and the WebSocket message types are defined once and used by both apps, with no build step for the shared code.
- **`ws` pinned via `overrides`:** `@nestjs/platform-ws` pins `ws@8.21.2`, which has a published memory-exhaustion bug (GHSA-37g9-w4hg-h9qr). The override forces the patched 8.23.x.

---

## 5. Assumptions

**Market data**
- All prices are **simulated** and in **INR**, with an NSE-style ₹0.05 tick size and a ±10% daily circuit band. No real market feed is used.
- The market is **always open**: there are no trading hours, holidays or pre-open sessions, and prices tick continuously.
- The first nine instruments reproduce the values in the reference image. The rest are realistic NSE large caps, plus synthetic `SYMxxx` instruments when `STOCK_COUNT` > 50.
- "Previous close", "Open" and the 52-week range are seeded at start-up. A server restart begins a new "day".

**Users and scale**
- A "user" is one browser tab (one WebSocket connection). There is **no login**. Each tab's selection is independent and saved in that browser's `localStorage`.
- Each user may watch up to **200 stocks** (configurable). The UI enforces the same limit the server does.
- One server process is enough for the brief's ≥ 50 users; it handles 500 with headroom (see §7). Scaling out horizontally is noted in §8.

**Environment**
- Runs locally on Node ≥ 20 with a modern evergreen browser (Chrome, Edge, Safari or Firefox, desktop or mobile).
- Times are shown in the **browser's local time zone**. The clock shows the server time of the latest update.
- The API and web app run on the same machine. The browser reaches the API through Vite's proxy, so no CORS or URL setup is needed. `VITE_WS_URL` can point the app at a different server.

**Interpreting the reference design**
- The reference image is a guide to layout and theme. Where it was inconsistent we chose functionally correct behaviour, as listed in §6.
- "First three columns sticky" means **Symbol, Company, LTP**, as the brief's text states.

---

## 6. UI notes and design decisions

- **The reference design** (`docs/reference/market-watch-reference.png`) appears to be a 1000 px-wide card shown at 1.5×. Colours were sampled from the image; sizes are measured pixels ÷ 1.5 (see `styles/tokens.css`). The design's font is slightly narrower than Inter, so the Symbol/Company columns are a few px wider than measured, so that names like `BHARTIARTL` aren't cut off.
- **Where the reference was ambiguous or inconsistent, we chose correct behaviour:**
  - The chips show "+2" (5 selected) but the image has 9+ rows. Here chips and rows always agree. The default selection is the 9 stocks in the image, and after that the selection is saved in `localStorage`.
  - The blank column after *Change %* shows an **intraday trend sparkline**, coloured by the day's direction, like Change %. Its header stays blank, as in the design.
  - The scrollbar implies more columns after *52W Low*: we added **Open, Prev Close, Change (₹), Avg Price, Bid, Ask**.
  - Sort icons on Symbol / LTP / Change % work. Clicking cycles through *A→Z or high→low*, then reversed, then off (selection order).
  - The margin, rounded corners and shadow around the card in the reference were screenshot framing, so the dashboard fills the whole window edge to edge.
  - The stock picker has **Select all** (or **Select matches** while searching) next to **Clear all**. It respects the per-user limit, and Escape closes the picker from anywhere.
  - The header clock shows the **server time of the latest update**, not the device clock, so it also tells you how fresh the data is.
- **Mobile (≤ 640 px):** compact header (time only), stacked full-width picker with 2 chips + "+N", a **bottom-sheet** picker, and narrower frozen columns (Company wraps to 2 lines) so there's still room to scroll the other columns on a 375 px screen. `overscroll-behavior-x: contain` stops the browser's back-swipe from firing while you scroll the table.
- **Accessibility:** a semantic `<table>` with `scope` and `aria-sort`; the picker follows the ARIA combobox + multi-select listbox pattern with full keyboard support (↑ ↓ Enter Esc, Backspace removes the last chip); visible focus; `prefers-reduced-motion` turns off the flash and animations.
- **Data:** simulated prices in INR. The market is always "open" (there are no trading hours).

---

## 7. Verifying the requirements

**Concurrency (≥ 50 users).** With the server running (`npm run dev` or `npm start`):

```bash
npm run loadtest -- --clients 50 --duration 30
npm run loadtest -- --clients 500 --symbols 20 --duration 10   # headroom
```

Each simulated user picks its own random symbols and keeps swapping them. The script reports latency, throughput and **isolation violations** (updates a client received for a symbol it didn't select). Results on a laptop, with the load generator running on the same machine:

| Clients | Tick | Updates/s delivered | p50 / p99 latency | Isolation violations |
|---|---|---|---|---|
| 50 × 10 symbols | 500 ms | ~400 | 1 ms / 2 ms | 0 |
| 500 × 20 symbols | 100 ms | ~61,500 | 5 ms / 10 ms | 0 |

`apps/server/test/concurrency.e2e.spec.ts` also runs automatically in `npm test`. It connects **50 clients** with different selections, unsubscribes half of them part-way through, and asserts that every client receives exactly its own symbols.

**Fault tolerance:** with a server running (for the slow-client case, start it with `MAX_BUFFERED_BYTES=16384 TICK_INTERVAL_MS=50`), run `npm run faulttest -- --url ws://localhost:3000/ws`. The script tries the following while a normal "observer" client keeps checking its own feed:

| Scenario | Result |
|---|---|
| Bad JSON, wrong types, unknown events, `__proto__`/unknown symbols, 5 KB symbol names | Error replies; socket stays open and works afterwards; no data leaked |
| 16 KB+ frame | Only that socket is closed (code 1009) |
| Subscribing to more than the limit | Capped at 200, and the client is told |
| 500 `resync` requests in a burst | Rate-limited (31 served); client throttled, not crashed |
| Rapid subscribe/unsubscribe churn | Only the final selection streams |
| A client that stops reading | Its updates are merged; the observer keeps streaming normally |
| 20 sockets killed without a close handshake | All cleaned up |
| Throughout | Observer received 0 foreign symbols; all its quotes stayed internally consistent |

The frontend was tested the same way in headless Chrome:

| Scenario | Result |
|---|---|
| Corrupt saved selection (duplicates, unknown symbols, invalid JSON) | Duplicates and unknown symbols removed, or falls back to the default selection |
| Server killed | Status goes to "Reconnecting", and the last values stay visible but dimmed |
| Server restarted with fewer instruments | Reconnects automatically, re-subscribes, and removes symbols that no longer exist |
| 30 rapid add/remove clicks | Table matches the selection exactly; no rows stuck on loading placeholders |
| Malformed server message | Ignored; the stream continues |
| Smoothness, production build, headless Chrome | 200 rows updating every 50 ms: steady 60 fps, p95 frame time 16.7 ms, 0 long tasks |

Other server failure paths: one bad tick can't stop the simulation loop (it's caught and logged), a busy port makes the server exit with a clear error, and `SIGTERM` shuts it down cleanly.

**Render efficiency:** `npm test -w apps/web` (see §4.1). Checking the live DOM with a `MutationObserver` over 3 s confirmed that only the changed cells' contents were touched, with no mutations outside them and no `<tr>` nodes replaced.

---

## 8. What we'd add for production (out of scope for this mock)

Horizontal scale-out (several gateway instances fed by Redis or NATS pub/sub, with a single market-data source), authentication and per-user watchlists stored server-side, a binary encoding (MessagePack) for large fan-out, row virtualisation for watchlists with thousands of rows, Playwright visual-regression tests against the reference, Docker, and CI.
