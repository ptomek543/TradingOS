import type { Candle } from "@/lib/market/types";

export type StochPoint = { time: number; k?: number; d?: number };

/**
 * TradingView's built-in Stochastic:
 *   %K = sma(stoch(close, high, low, kLength), kSmoothing)
 *   %D = sma(%K, dSmoothing)
 * Bars before there is enough history have no value.
 */
export function stochastic(
  candles: Candle[],
  kLength: number,
  kSmoothing: number,
  dSmoothing: number,
): StochPoint[] {
  const n = candles.length;
  const raw: (number | undefined)[] = new Array(n);
  let prev: number | undefined;
  for (let i = 0; i < n; i++) {
    if (i < kLength - 1) continue;
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - kLength + 1; j <= i; j++) {
      if (candles[j].high > hi) hi = candles[j].high;
      if (candles[j].low < lo) lo = candles[j].low;
    }
    // A flat range has no defined position; hold the previous reading.
    raw[i] = hi > lo ? (100 * (candles[i].close - lo)) / (hi - lo) : (prev ?? 50);
    prev = raw[i];
  }
  const k = sma(raw, kSmoothing);
  const d = sma(k, dSmoothing);
  return candles.map((c, i) => ({ time: c.time, k: k[i], d: d[i] }));
}

function sma(xs: (number | undefined)[], len: number): (number | undefined)[] {
  const out: (number | undefined)[] = new Array(xs.length);
  let sum = 0;
  let count = 0; // defined values in the current window
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    if (x === undefined) {
      sum = 0;
      count = 0;
      continue;
    }
    sum += x;
    count++;
    if (count > len) {
      sum -= xs[i - len] as number;
      count = len;
    }
    if (count === len) out[i] = sum / len;
  }
  return out;
}
