export type Interval = "5s" | "15s" | "1m" | "5m" | "15m" | "1h" | "4h" | "1d" | "1w";

export const INTERVALS: { value: Interval; label: string }[] = [
  { value: "5s", label: "5s" },
  { value: "15s", label: "15s" },
  { value: "1m", label: "1m" },
  { value: "5m", label: "5m" },
  { value: "15m", label: "15m" },
  { value: "1h", label: "1H" },
  { value: "4h", label: "4H" },
  { value: "1d", label: "1D" },
  { value: "1w", label: "1W" },
];

/** Bar length in seconds. */
export const INTERVAL_SECONDS: Record<Interval, number> = {
  "5s": 5,
  "15s": 15,
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "1h": 3600,
  "4h": 14400,
  "1d": 86400,
  "1w": 604800,
};

/** Length of a sub-minute interval in seconds, or null for minute-and-up intervals. */
export function secondsOf(interval: Interval): number | null {
  const m = /^(\d+)s$/.exec(interval);
  return m ? Number(m[1]) : null;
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
