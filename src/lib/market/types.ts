export type Interval = "1m" | "5m" | "15m" | "1h" | "4h" | "1d" | "1w";

export const INTERVALS: { value: Interval; label: string }[] = [
  { value: "1m", label: "1m" },
  { value: "5m", label: "5m" },
  { value: "15m", label: "15m" },
  { value: "1h", label: "1H" },
  { value: "4h", label: "4H" },
  { value: "1d", label: "1D" },
  { value: "1w", label: "1W" },
];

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
  getCandles(symbol: string, interval: Interval, limit?: number): Promise<Candle[]>;
  /** Streams live updates for the current bar. Returns an unsubscribe function. */
  subscribe(symbol: string, interval: Interval, onCandle: (c: Candle) => void): () => void;
}
