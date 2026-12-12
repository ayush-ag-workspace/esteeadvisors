/**
 * Wire protocol shared by the NestJS server and the React client.
 *
 * This package holds TYPES ONLY. Both apps use `import type`, so nothing from
 * here exists at runtime and neither app needs a build step for it.
 */

/** A tradable instrument. Static for the lifetime of the server. */
export interface Instrument {
  symbol: string;
  name: string;
}

/** Full market state of one instrument. All prices are in INR. */
export interface Quote {
  symbol: string;
  /** Last traded price */
  ltp: number;
  /** ltp - prevClose */
  change: number;
  /** (ltp - prevClose) / prevClose * 100, rounded to 2 dp */
  changePct: number;
  open: number;
  prevClose: number;
  dayHigh: number;
  dayLow: number;
  /** Shares traded today (monotonically increasing) */
  volume: number;
  /** Volume-weighted average price for the day */
  avgPrice: number;
  bid: number;
  ask: number;
  high52w: number;
  low52w: number;
}

/** Fields that can change on a tick. */
export type QuoteField = Exclude<keyof Quote, 'symbol'>;

/** A delta for one instrument: only the fields that changed. */
export type QuotePatch = Partial<Pick<Quote, QuoteField>>;

// ---------------------------------------------------------------------------
// Client -> Server. Uses the NestJS WsAdapter envelope: { event, data }.
// ---------------------------------------------------------------------------

export interface SubscribeMessage {
  event: 'subscribe';
  data: { symbols: string[] };
}

export interface UnsubscribeMessage {
  event: 'unsubscribe';
  data: { symbols: string[] };
}

/** Ask the server to resend a full snapshot of the current subscription set. */
export interface ResyncMessage {
  event: 'resync';
  data?: undefined;
}

export type ClientMessage = SubscribeMessage | UnsubscribeMessage | ResyncMessage;

// ---------------------------------------------------------------------------
// Server -> Client. Discriminated by `type`.
// ---------------------------------------------------------------------------

/** Sent once, right after the connection opens. */
export interface InstrumentsMessage {
  type: 'instruments';
  items: Instrument[];
  /** Current simulation tick interval (informational). */
  intervalMs: number;
  /** Maximum symbols one client may subscribe to; the UI enforces it too. */
  maxSymbols: number;
  ts: number;
}

/** Full rows for symbols the client has just subscribed to, or after a resync. */
export interface SnapshotMessage {
  type: 'snapshot';
  ts: number;
  quotes: Quote[];
  /** Recent LTP history per symbol (oldest -> newest), used for the trend sparkline. */
  history: Record<string, number[]>;
}

/**
 * Changes from one simulation tick, filtered to this client's subscriptions.
 * Only symbols that changed are present, and only their changed fields.
 */
export interface DeltaMessage {
  type: 'delta';
  ts: number;
  quotes: Record<string, QuotePatch>;
}

/** Liveness + server clock, sent to every client once per second. */
export interface HeartbeatMessage {
  type: 'heartbeat';
  ts: number;
}

export interface ErrorMessage {
  type: 'error';
  message: string;
}

export type ServerMessage =
  | InstrumentsMessage
  | SnapshotMessage
  | DeltaMessage
  | HeartbeatMessage
  | ErrorMessage;
