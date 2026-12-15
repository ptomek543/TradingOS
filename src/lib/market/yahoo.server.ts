import type { Candle, Interval } from "./types";

/**
 * CME futures from Yahoo Finance's public chart endpoint: free, no key,
 * delayed ~10 minutes (CME's rule for free data), 1-minute bars at the finest.
 * Called from our own API routes because Yahoo blocks browser (CORS) requests.
 */
const BASE = "https://query1.finance.yahoo.com/v8/finance/chart";

/** "NQ1!" (TradingView continuous contract) -> "NQ=F" (Yahoo). */
export function toYahooSymbol(symbol: string) {
  return symbol.replace(/1!$/, "") + "=F";
}

/** Yahoo interval + history range per chart timeframe; 4h is built from 1h. */
const PLAN: Partial<Record<Interval, { interval: string; range: string; step: number; bucket?: number }>> = {
  "1m": { interval: "1m", range: "5d", step: 60 },
  "5m": { interval: "5m", range: "1mo", step: 300 },
  "15m": { interval: "15m", range: "1mo", step: 900 },
  "1h": { interval: "60m", range: "6mo", step: 3600 },
  "4h": { interval: "60m", range: "2y", step: 3600, bucket: 4 * 3600 },
  "1d": { interval: "1d", range: "5y", step: 86400 },
  "1w": { interval: "1wk", range: "10y", step: 604800 },
};

export class UnsupportedIntervalError extends Error {}

type ChartResult = {
  meta: { regularMarketPrice?: number; chartPreviousClose?: number; previousClose?: number; shortName?: string };
  timestamp?: number[];
  indicators: {
    quote: { open: (number | null)[]; high: (number | null)[]; low: (number | null)[]; close: (number | null)[]; volume: (number | null)[] }[];
  };
};

// Tiny cache so many open tabs / fast polling don't hammer Yahoo.
const cache = new Map<string, { at: number; value: Promise<ChartResult> }>();
const TTL_MS = 2000;

function fetchChart(ySymbol: string, params: Record<string, string>): Promise<ChartResult> {
  const qs = new URLSearchParams(params).toString();
  const key = `${ySymbol}?${qs}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

  const value = fetch(`${BASE}/${encodeURIComponent(ySymbol)}?${qs}`, {
    headers: { "User-Agent": "Mozilla/5.0 (TradingOS)" },
    cache: "no-store",
  }).then(async (res) => {
    if (!res.ok) throw new Error(`Yahoo ${res.status}`);
    const json = await res.json();
    const result = json?.chart?.result?.[0] as ChartResult | undefined;
    if (!result) throw new Error(json?.chart?.error?.description ?? "No data");
    return result;
  });
  value.catch(() => cache.delete(key));
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  return value;
}

function toCandles(r: ChartResult, step: number): Candle[] {
  const q = r.indicators.quote[0];
  const out: Candle[] = [];
  (r.timestamp ?? []).forEach((t, i) => {
    const [o, h, l, c] = [q.open[i], q.high[i], q.low[i], q.close[i]];
    if (o == null || h == null || l == null || c == null) return;
    out.push({ time: t, open: o, high: h, low: l, close: c, volume: q.volume[i] ?? 0 });
  });

  // Yahoo stamps the newest (still forming) bar with the last trade time, not
  // the bar's start. Snap it onto the bar grid, merging if it's the same bar.
  const last = out.at(-1);
  const prev = out.at(-2);
  if (last && prev && (last.time - prev.time) % step !== 0) {
    last.time = prev.time + Math.floor((last.time - prev.time) / step) * step;
    if (last.time === prev.time) {
      out.pop();
      prev.high = Math.max(prev.high, last.high);
      prev.low = Math.min(prev.low, last.low);
      prev.close = last.close;
      prev.volume = Math.max(prev.volume, last.volume);
    }
  }
  return out;
}

function bucketize(candles: Candle[], size: number): Candle[] {
  const out: Candle[] = [];
  for (const c of candles) {
    const t = Math.floor(c.time / size) * size;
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

/**
 * Bars for a futures symbol. With `since` (unix seconds), only bars from
 * then on: used for cheap polling of the newest bars.
 */
export async function getFuturesCandles(symbol: string, interval: Interval, since?: number) {
  const plan = PLAN[interval];
  if (!plan) throw new UnsupportedIntervalError("Futures data starts at 1-minute bars.");
  const params: Record<string, string> = { interval: plan.interval, includePrePost: "true" };
  if (since) {
    // Start a full bucket back so the newest (possibly partial) bar is rebuilt whole.
    params.period1 = String(since - (plan.bucket ?? 0) - 60);
    params.period2 = String(Math.floor(Date.now() / 1000) + 60);
  } else {
    params.range = plan.range;
  }
  const candles = toCandles(await fetchChart(toYahooSymbol(symbol), params), plan.step);
  return plan.bucket ? bucketize(candles, plan.bucket) : candles;
}

export type FuturesQuote = { symbol: string; lastPrice: number; changePercent: number };

export async function getFuturesQuote(symbol: string): Promise<FuturesQuote> {
  const r = await fetchChart(toYahooSymbol(symbol), { interval: "1d", range: "1d" });
  const last = r.meta.regularMarketPrice ?? 0;
  const prev = r.meta.chartPreviousClose ?? r.meta.previousClose ?? 0;
  return { symbol, lastPrice: last, changePercent: prev ? ((last - prev) / prev) * 100 : 0 };
}
