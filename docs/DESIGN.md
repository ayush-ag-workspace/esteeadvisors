# Real-Time Market Watch: Design & Build Plan

> **Status: implemented.** This is the original plan; the README describes the final build. Where the build differs from the plan:
> - Client messages use the NestJS envelope `{ event, data }`, and the server also sends a 1 s `heartbeat` (it drives the clock and lets the client spot a dead connection).
> - We used NestJS **11**, because 12 is ESM-only and Jest can't load it.
> - The final type scale is 14px body / 15px symbol, and the Symbol and Company columns are 128px / 152px. The reference's font is narrower than Inter, so these are slightly wider than measured, to keep long symbols readable.
> - Added `PATCH /api/simulation` (change the interval while running) and `GET /api/health` (streaming stats).
>
> Scope: a **lightweight mock** for a hiring assignment, not a production system.
> We cover every stated requirement and evaluation criterion, and skip infra and ops extras.
> Reference design: `docs/reference/market-watch-reference.png` (taken from the PDF at 1536×1024).

---

## 1. Requirements → design traceability

| # | Requirement (from PDF) | How we satisfy it | How we prove it |
|---|---|---|---|
| FE-A1 | Tabular stock data | Hand-built `<table>` with a declarative column config (no table library) | Visual check |
| FE-A2 | Horizontal scrolling | Scroll container `overflow-x: auto`, `table-layout: fixed` with `<colgroup>` widths | Desktop + mobile |
| FE-A3 | First 3 columns sticky | `position: sticky; left: <offset>` on Symbol / Company / LTP, with a shadow on the edge once scrolled | Scroll test on 375px |
| FE-A4 | Continuous updates | WebSocket stream → external quote store | Live demo |
| FE-A5 | **Only changed cells re-render** | One store subscription per cell (`useSyncExternalStore`, key = `symbol:field`); memoised rows that never re-render for price ticks | React Profiler + a render-count unit test |
| FE-A6 | Smooth under load | Ticks batched into one notify per `requestAnimationFrame`; fixed layout + `tabular-nums` so the table doesn't reflow | Profiler, 60fps at 100 symbols |
| FE-B | Multi-select add/remove | Custom `MultiSelect` (chips, "+N" overflow, search, checkboxes). Selection diff → `subscribe`/`unsubscribe` | Unaffected rows don't re-render (keyed memo rows) |
| FE-C | Pixel accuracy + mobile | Design tokens taken from the reference (§2); a breakpoint at 640px | Side-by-side check against the reference |
| BE-A | Simulate N stocks, configurable interval | `STOCK_COUNT` and `TICK_INTERVAL_MS` env vars; a random-walk price model | Change the env vars and restart |
| BE-A | Subscribe mechanism + efficient distribution | Raw WebSocket (`@nestjs/platform-ws`), symbol→clients index, **delta-only** batched message per client per tick | Load test |
| BE-B | ≥50 concurrent users, isolated selections | Per-connection subscription set; each client's message is filtered to its own symbols | `npm run loadtest`: 50+ clients, 0 isolation violations |
| DEL-5 | Documentation | README: setup, run, architecture, decisions, assumptions | — |

---

## 2. Reference design analysis

The reference is a 1536px-wide image. It appears to be a **1024px-wide layout rendered at 1.5×**: dividing by 1.5 gives a 14px body font, 40px rows and a 40px select, all standard values. All sizes below are in **CSS px at 1×**.

### Layout measurements
| Element | Size |
|---|---|
| Card | full width, page padding ~14px, radius 12px, soft shadow, white |
| Header bar | 57px tall, bg `#1B243F`, top corners rounded |
| Logo icon | ~32px, indigo `#667AFB` (bars + up-trend arrow) |
| Title "Market Watch" | ~20px, weight 600, white |
| Right cluster | green dot `#01C276` · "Live" · 1px divider `#96A0BE` · "Nov 17, 2025  02:30:45 PM" (~13px, `#D9DCE8`) · refresh icon ~20px white |
| Filter section | ~76px tall, white; "Select Stocks" 14px, weight 600, `#0B132F` |
| Select control | ~428×40px, border `#E5E9F7`, radius 8px; chips ~27px tall, bg `#EFF0FA`, radius 6px, 13px text, × icon `#273468`; "+N" chip; chevron `#354278` |
| Table header row | 46px, bg `#F3F4F9`, 13px weight 500, `#273569`; sort icons `#9FA7C5` |
| Body rows | 40px (rows with a wrapped company name ~50px), row border `#F0F2F8`, column dividers `#EEF0F6` |
| Text | Symbol: 14px, weight 700, `#0B132F`; Company: 14px, weight 400; LTP: 14px, weight 700; other cells: 14px, weight 400 |
| Up / Down | `▲ +2.35%` `#0A9F5C` · `▼ -0.72%` `#F0383F` |
| Scrollbar | track `#ECECF4`, thumb `#A5A7B6`, ~8px, rounded |
| Page bg | `#F6F7FD` |
| Font | Inter (self-hosted via `@fontsource/inter`) |

### Column widths (1×, derived from the divider lines)
| Symbol | Company | LTP | Change % | *(blank)* | Day High | Day Low | Volume | 52W High | 52W Low | … |
|---|---|---|---|---|---|---|---|---|---|---|
| 107 | 157 | 93 | 95 | 83 (sparkline) | 101 | 93 | 84 | 93 | 92 | Open · Prev Close · Change ₹ · Avg Price · Bid · Ask (~93 each) |

**Sticky = Symbol + Company + LTP** (left offsets 0 / 107 / 264, 357px in total).

### Observations and inconsistencies (handled as assumptions)
1. A **blank ~83px column** sits after Change % (blank header). **Decision: an intraday trend sparkline**, with the header left blank to match the design (`aria-label="Trend"`).
2. The scrollbar thumb covers about half the track, so **more columns exist beyond 52W Low**. **Decision: add Open, Prev Close, Change ₹, Avg Price, Bid, Ask** (~93px each, same cell style).
3. The chips show 3 + "+2" (5 selected), but the table shows 9+ rows. We'll make chips and rows always agree. The default selection is the 9 symbols in the screenshot.
4. A partial 10th row at the bottom means the **table body scrolls vertically** inside the card, with a sticky header row.
5. The reference has sort icons on Symbol, LTP and Change %. **Decision: sorting works.** Clicking cycles asc → desc → off (selection order). When the sort column is a live field, rows re-order **at most once per second**.
6. Prices are formatted `₹ 1,425.60` (rupee sign, space, Indian grouping, 2 decimals). Volume is compact: `12.5M`.

---

## 3. Tech stack (mandated + chosen)

| Area | Choice | Why |
|---|---|---|
| Frontend | React 19 + Vite + TypeScript | Mandated |
| Styling | CSS Modules + CSS custom properties (tokens) | No runtime cost; easy to match exact pixels |
| State | Small hand-written external store + `useSyncExternalStore` | Lets each cell subscribe separately; no Redux or Zustand needed |
| Backend | NestJS 11 + TypeScript | Mandated (v11: CommonJS, works with Jest) |
| Transport | `@nestjs/platform-ws` (raw `ws`) | The PDF says "WebSockets". It's lighter than Socket.IO, and we only need a simple topic index |
| Shared types | `packages/shared` (type-only, no build step) | One protocol definition used by both apps; `import type` is erased at compile time |
| Repo | npm workspaces, `concurrently` for `npm run dev` | Nothing to install beyond Node |
| Tests | Jest (Nest default), Vitest + Testing Library (web) | Minimal: the tests that prove the key claims |

---

## 4. Repository layout

```
esteeadvisors/
├─ package.json                # workspaces + scripts: dev, build, test, loadtest
├─ packages/shared/src/protocol.ts   # Quote, ClientMsg, ServerMsg types
├─ apps/server/                # NestJS
│  └─ src/
│     ├─ main.ts               # WsAdapter, CORS
│     ├─ config.ts             # env: PORT, STOCK_COUNT, TICK_INTERVAL_MS, UPDATE_RATIO
│     ├─ market/
│     │  ├─ instruments.ts     # seed list (NIFTY-style names) + synthetic SYMxxx up to N
│     │  ├─ price-model.ts     # pure fn: random walk, 0.05 tick size
│     │  ├─ market.service.ts  # state Map<symbol, Quote>, tick loop → emits deltas
│     │  └─ market.controller.ts  # GET /api/instruments, GET /api/health (clients, symbols)
│     └─ stream/
│        ├─ subscription.registry.ts  # client↔symbol indexes
│        └─ market.gateway.ts         # connect/disconnect, subscribe/unsubscribe, fan-out
├─ apps/web/                   # React + Vite
│  └─ src/
│     ├─ main.tsx, App.tsx
│     ├─ styles/tokens.css, global.css
│     ├─ data/
│     │  ├─ socket.ts          # connect, reconnect with backoff, resubscribe, dispatch
│     │  ├─ quoteStore.ts      # per-cell subscriptions, rAF-batched notify
│     │  ├─ selectionStore.ts  # ordered symbols, persisted in localStorage
│     │  └─ hooks.ts           # useQuoteField, useSelection, useConnection
│     ├─ lib/format.ts         # cached Intl formatters
│     └─ components/
│        ├─ Header/            # Logo, LiveStatus, ServerClock, RefreshButton
│        ├─ MultiSelect/       # generic, reusable
│        └─ MarketTable/       # MarketTable, HeaderCell, Row, cells, columns.ts
├─ scripts/loadtest.ts         # N ws clients, isolation + latency report
├─ docs/DESIGN.md, docs/reference/
└─ README.md
```

---

## 5. WebSocket protocol (`packages/shared`)

Plain JSON with readable keys. The server sends **deltas only**: changed fields, for the symbols this client watches.

```ts
// client → server (NestJS WsAdapter envelope)
{ event: 'subscribe',   data: { symbols: string[] } }
{ event: 'unsubscribe', data: { symbols: string[] } }
{ event: 'resync' }                      // refresh button: resend snapshot of current set

// server → client
{ type: 'instruments', items: { symbol, name }[] }          // on connect
{ type: 'snapshot', ts, quotes: Quote[], history: Record<symbol, number[]> } // full rows + last 40 LTPs for the sparkline
{ type: 'delta', ts, quotes: Record<symbol, Partial<Quote>> } // one batched msg per client per tick
{ type: 'heartbeat', ts }                                     // every 1s: liveness + header clock
{ type: 'error', message }

type Quote = { symbol, name, ltp, change, changePct, open, prevClose,
               dayHigh, dayLow, volume, high52w, low52w, avgPrice, bid, ask }
```

---

## 6. Backend design

**Market simulation (`MarketService`)**
- `STOCK_COUNT` (default 50) instruments: about 50 real-sounding NSE names, then synthetic `SYM051…` up to N.
- Base prices and 52W ranges are seeded so the default rows look like the reference (RELIANCE ≈ 1,425, etc.).
- A self-correcting `setTimeout` loop runs every `TICK_INTERVAL_MS` (default 500ms).
- Each tick moves a **random subset** of stocks (`UPDATE_RATIO`, default 0.4). Not every stock changes every tick, which is realistic and shows off cell-level rendering.
- Price model: `ltp *= 1 + σ·N(0,1)`, rounded to a ₹0.05 tick and clamped to a sane band. Volume increases by a random lot. Day High/Low and 52W values change **only when crossed**, so those cells rarely re-render.
- Each tick produces `Map<symbol, Partial<Quote>>` containing only the fields that actually changed, and passes it to the gateway through a plain callback/EventEmitter.

**Subscriptions (`SubscriptionRegistry`)**
- `Map<clientId, Set<symbol>>` and the inverse `Map<symbol, Set<clientId>>`.
- Subscribe/unsubscribe are O(k) set operations. Unknown symbols are rejected, and each client is capped at 200 symbols.
- Each connection has its own set, so clients can't interfere with each other (BE-B).

**Fan-out (`MarketGateway.onTick`)**
1. For each changed symbol, look up its subscribers. Add `symbol → patch` to that client's batch.
2. For each client with a non-empty batch, run **one** `JSON.stringify` and **one** `ws.send`.
3. Cost is proportional to *(changed symbols × their subscribers)*. Symbols nobody watches cost nothing beyond the simulation.
4. Basic backpressure: if `ws.bufferedAmount` exceeds a threshold, skip that client this tick and merge the patch into the next one. Prices only matter at their latest value, so dropping intermediate values is safe.
- On subscribe, send a `snapshot` of the new symbols straight away so the row shows data at once. The server keeps a 40-point ring buffer of LTPs per symbol, so the sparkline is drawn immediately rather than filling up from empty.
- A ping every 30s drops dead connections.

**Why this scales well enough for the brief:** all work happens on one event loop. At 50 clients × 20 symbols × 2 ticks/s, that is only ~100 small sends per second. The load test targets 50 clients and also shows headroom at 200–500.

---

## 7. Frontend design

### 7.1 Render strategy (the core of the evaluation)
```
WS message ─▶ quoteStore.apply(delta)          // mutate Map<symbol, Quote>, mark "SYM:field" dirty
                     │  (requestAnimationFrame batches all ticks within one frame)
                     ▼
             notify only listeners of dirty keys
                     ▼
   <Cell symbol="TCS" field="ltp"/>  ── useSyncExternalStore(subscribe(key), get(key))
```
- **Cell** components subscribe to exactly one `symbol:field`, and the value they read is a primitive, so `Object.is` comparison is trivial. Only cells whose value changed re-render.
- **Row** = `memo(({symbol}) => …)`. It renders once on mount and never again for price ticks.
- **Body** depends only on the selected symbols (and the sort order). Adding or removing a symbol mounts or unmounts one keyed row, and other rows don't re-render (FE-B).
- **Header clock and Live status** subscribe to their own small stores, so their updates don't touch the table.
- **Layout stability:** `table-layout: fixed` + `<colgroup>` + `font-variant-numeric: tabular-nums`. Changing digits never resizes columns or reflows the table.
- **Change flash (subtle):** when LTP changes, the cell runs a 600ms background fade via `element.animate()` on a ref. No extra React state. Turned off under `prefers-reduced-motion`.
- **Sparkline cell:** it subscribes only to `symbol:ltp` and adds each new value to a 40-point ring buffer on the client (seeded from the snapshot). It draws an inline SVG `<polyline>` (~75×24px): green if the latest price is ≥ the first point, red otherwise. Its render cost is the same as the LTP cell's, and no chart library is used.
- **Sorting:** `useSortedSymbols(selection, sort)`. For a static key (Symbol) it sorts once. For a live key (LTP / Change %) it re-sorts on a 1s interval and emits a new array **only if the order actually changed**. Rows are keyed memo components, so a re-order moves DOM nodes without re-rendering any cell. The header cell shows `aria-sort` and the active arrow.
- **Formatting:** cached `Intl.NumberFormat('en-IN')` instances. Compact volume uses `K/M/B` to match the reference's "12.5M".

### 7.2 Table (no library)
- Columns are declared in `columns.ts` as `{ id, header, width, sticky?, align, sortable?, field, render }`, and both the header and the rows are generated from this one config.
- Sticky columns: `position: sticky` with cumulative `left` values computed from the config. Header cells are also `top: 0` sticky, and the top-left corner cells get the highest z-index. We use `border-collapse: separate` because sticky positioning breaks with collapsed borders.
- The shadow at the sticky edge appears only after the user scrolls right. An `IntersectionObserver` on a 1px sentinel toggles a class: no scroll handler, no re-render.
- The body scrolls vertically inside the card with `max-height`. `overscroll-behavior-x: contain` stops iOS/Android back-swipe while scrolling the table.
- Empty state when nothing is selected; skeleton rows until the first snapshot arrives.

### 7.3 Multi-select dropdown (custom, generic)
- `MultiSelect<T>` props: `options`, `value`, `onChange`, `getLabel`, `maxVisibleChips`.
- Control: up to 3 chips (2 on mobile) plus a `+N` chip, each chip with × to remove, and a chevron.
- Popover: a search box, a checkbox list (selected items first), and "Clear all".
- Keyboard: ↑/↓/Enter/Esc; Backspace removes the last chip. ARIA combobox + listbox; closes on outside click.
- Changing the selection updates `selectionStore` (ordered, persisted). `socket.ts` diffs the previous and new sets and sends only `subscribe`/`unsubscribe` for the symbols that changed.

### 7.4 Header
Logo · title on the left. On the right: Live status (green Live / amber Reconnecting / red Offline, driven by socket state) · the **server** timestamp of the last tick (throttled to 1/s) · a refresh button that sends `resync`, or reconnects immediately if the socket is offline.

### 7.5 Responsive / mobile (≤ 640px)
| Area | Mobile behaviour |
|---|---|
| Page | Card goes edge to edge (no page padding, no radius) |
| Header | 52px tall; the date is hidden and only the time shows (`02:30:45 PM`); 18px title |
| Filter | "Select Stocks" label stacked above a full-width control; 2 visible chips + `+N` |
| Dropdown | Opens as a **bottom sheet** (max 70vh, Done button) instead of an anchored popover |
| Table | Narrower sticky columns: Symbol 84 / Company 110 (2-line clamp, 13px) / LTP 84 = 278px, leaving ~97px to scroll on a 375px screen; 44px touch-friendly rows |
| Tablet (641–1024) | Desktop layout with smaller margins |

---

## 8. Verification (to keep in the README)
1. **Render proof:** a Vitest test wraps the table in React `<Profiler>`, applies a delta that changes one field of one symbol, and asserts that only that one cell committed. For a visual demo, use React DevTools "Highlight updates" (no custom debug overlay, to keep it light).
2. **Concurrency proof:** `npm run loadtest -- --clients 50 --duration 30` opens N WebSocket clients, each with its own random symbol set that it reshuffles now and then. It reports: clients connected, messages/s, p50/p95 latency (`Date.now() - ts`), and **isolation violations (must be 0)**. We also run it at 200 to show headroom.
3. **Unit tests:** price model bounds and tick size; registry subscribe/unsubscribe/disconnect cleanup; fan-out filtering.
4. **Manual:** Chrome DevTools at 375×812 (sticky columns, sheet dropdown, scrolling) and at 1536px side by side with the reference.

---

## 9. Build plan (milestones)
1. Scaffold the workspaces, shared protocol types, and lint/format configs.
2. Backend: instruments, price model, market service tick loop, registry, gateway, health endpoint.
3. Load-test script plus backend unit tests.
4. Frontend data layer: socket, quote store, selection store, hooks.
5. Static table pixel-matched to the reference (tokens, column config, sticky, scrollbars).
6. Wire live data in; flash; render-proof test.
7. MultiSelect (desktop popover + mobile sheet).
8. Header (live status, clock, refresh).
9. Mobile pass and polish.
10. README: setup, run, architecture diagram, decisions, assumptions, verification steps, screenshots.

## 10. Explicitly out of scope (it's a mock)
Auth, persistence or a database, Docker, Redis or multi-instance scale-out, real market feeds, binary encodings, Web Workers, E2E browser automation, CI. The README mentions each of these as a "how we'd take it to production" note.

## 11. Assumptions
- Prices are in INR with an NSE-style ₹0.05 tick size. The data is simulated, and "market hours" don't apply (it ticks all the time).
- On first visit, the default selection is the 9 symbols from the reference; after that it's persisted in localStorage.
- The timestamp in the header is the server time of the latest tick, not the client's clock.
- Sticky columns are the first three: Symbol, Company and LTP, as the PDF text says.
- Node 20+.
