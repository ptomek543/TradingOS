import { tzOffset } from "../time";
import { barStart, intervalSeconds, type Candle, type Interval } from "./types";
import { isFutures } from "./futures";

/** CME futures trade 18:00–17:00 New York time, so their trading day starts at 18:00 ET. */
const SESSION_SHIFT = 6 * 3600;

/**
 * Start of the bar containing `t`, the way TradingView draws it:
 * - Crypto: plain UTC buckets (days start at 00:00 UTC).
 * - Futures: days and weeks are trading days (from 18:00 ET), stamped with
 *   their date at 00:00 UTC; 2h+ bars line up with the 18:00 ET open.
 */
export function bucketStart(t: number, interval: Interval, symbol: string): number {
  const size = intervalSeconds(interval);
  if (!isFutures(symbol) || size < 7200) return barStart(t, interval);
  const off = tzOffset(t, "America/New_York") + SESSION_SHIFT;
  const start = barStart(t + off, interval);
  return size >= 86400 ? start : start - off;
}

/** Folds bars (sorted by time) into bars of `interval`, with `bucketStart`'s alignment. */
export function bucketizeFor(symbol: string, candles: Candle[], interval: Interval): Candle[] {
  const out: Candle[] = [];
  for (const c of candles) {
    const t = bucketStart(c.time, interval, symbol);
    const last = out.at(-1);
    if (last && last.time === t) {
      last.high = Math.max(last.high, c.high);
      last.low = Math.min(last.low, c.low);
      last.close = c.close;
      last.volume += c.volume;
    } else if (!last || t > last.time) out.push({ ...c, time: t });
  }
  return out;
}
