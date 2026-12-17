import { NoDataFeedError, type Candle, type Interval } from "./types";

/**
 * CME futures (continuous front-month, TradingView-style "1!" symbols).
 * History comes from Yahoo Finance through our own API route (free; 1-minute
 * bars for the last 30 days, 5–30 minute bars for 60 days, hourly for 2
 * years, daily for decades).
 */
export function isFutures(symbol: string) {
  return symbol.endsWith("1!");
}

/** Bars between `from` and `to` (unix seconds). */
export async function getFuturesRange(symbol: string, interval: Interval, from: number, to: number): Promise<Candle[]> {
  const qs = new URLSearchParams({ symbol, interval, from: String(Math.floor(from)), to: String(Math.ceil(to)) });
  const res = await fetch(`/api/market/futures/candles?${qs}`);
  const body = await res.json();
  if (res.status === 422) throw new NoDataFeedError(body.error);
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as Candle[];
}
