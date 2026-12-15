/**
 * A timeframe: a count and a unit, like TradingView's. "5s", "15m", "4h",
 * "1d", "2w"... Any count works; bars a source doesn't offer are built from
 * smaller ones.
 */
export type Interval = string;

const UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 } as const;
type Unit = keyof typeof UNIT_SECONDS;

/** Longest supported bar: 12 weeks. */
const MAX_SECONDS = 12 * 604800;

export function parseInterval(iv: string): { count: number; unit: Unit; seconds: number } | null {
  const m = /^(\d{1,4})([smhdw])$/.exec(iv);
  if (!m) return null;
  const count = Number(m[1]);
  const unit = m[2] as Unit;
  const seconds = count * UNIT_SECONDS[unit];
  if (count < 1 || seconds > MAX_SECONDS) return null;
  return { count, unit, seconds };
}

export const isInterval = (iv: string) => parseInterval(iv) !== null;

/** Bar length in seconds (1h for anything unparseable). */
export function intervalSeconds(iv: Interval): number {
  return parseInterval(iv)?.seconds ?? 3600;
}

/** TradingView-style label: 5s, 15m, 4H, 1D, 1W. */
export function intervalLabel(iv: Interval): string {
  const p = parseInterval(iv);
  if (!p) return iv;
  return p.unit === "s" || p.unit === "m" ? `${p.count}${p.unit}` : `${p.count}${p.unit.toUpperCase()}`;
}

/** Normalizes e.g. "60m" to "1h", so the same bar length has one name. */
export function normalizeInterval(iv: Interval): Interval {
  const p = parseInterval(iv);
  if (!p) return iv;
  for (const unit of ["w", "d", "h", "m"] as const) {
    const size = UNIT_SECONDS[unit];
    if (p.seconds >= size && p.seconds % size === 0) return `${p.seconds / size}${unit}`;
  }
  return `${p.seconds}s`;
}

/** The timeframe menu, grouped like TradingView's. */
export const INTERVAL_GROUPS: { label: string; intervals: Interval[] }[] = [
  { label: "Seconds", intervals: ["1s", "5s", "10s", "15s", "30s"] },
  { label: "Minutes", intervals: ["1m", "2m", "3m", "5m", "10m", "15m", "30m", "45m"] },
  { label: "Hours", intervals: ["1h", "2h", "3h", "4h"] },
  { label: "Days", intervals: ["1d", "1w"] },
];

/** Shown as buttons in the top bar until the user changes them. */
export const DEFAULT_FAVORITE_INTERVALS: Interval[] = ["5s", "15s", "1m", "5m", "15m", "1h", "4h", "1d", "1w"];

/** Length of a sub-minute interval in seconds, or null for minute-and-up intervals. */
export function secondsOf(interval: Interval): number | null {
  const p = parseInterval(interval);
  return p && p.seconds < 60 ? p.seconds : null;
}

/** Start of the bar containing `t` (unix seconds). Weeks start on Monday. */
export function barStart(t: number, interval: Interval) {
  const size = intervalSeconds(interval);
  if (size % 604800 === 0) {
    const MONDAY = 4 * 86400; // the epoch was a Thursday
    return Math.floor((t - MONDAY) / size) * size + MONDAY;
  }
  return Math.floor(t / size) * size;
}

/** Folds bars (sorted by time) into bars of `interval`. */
export function bucketize(candles: Candle[], interval: Interval): Candle[] {
  const out: Candle[] = [];
  for (const c of candles) {
    const t = barStart(c.time, interval);
    const last = out.at(-1);
    if (last && last.time === t) {
      last.high = Math.max(last.high, c.high);
      last.low = Math.min(last.low, c.low);
      last.close = c.close;
      last.volume += c.volume;
    } else out.push({ ...c, time: t });
  }
  return out;
}

/** One OHLCV bar. `time` is a UNIX timestamp in seconds (UTC). */
export type Candle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type SymbolInfo = {
  symbol: string;
  base: string;
  quote: string;
};

/**
 * A market data source. Crypto via Binance is the first one; stocks, forex etc.
 * plug in later by implementing this interface.
 */
export interface MarketDataProvider {
  id: string;
  /** Shown next to the symbol on the chart, e.g. "Binance". */
  label: string;
  getCandles(symbol: string, interval: Interval, limit?: number): Promise<Candle[]>;
  /** Streams live updates for the current bar. Returns an unsubscribe function. */
  subscribe(symbol: string, interval: Interval, onCandle: (c: Candle) => void): () => void;
}

/** Thrown by a provider that knows the symbol but has no data feed for it yet. */
export class NoDataFeedError extends Error {}
