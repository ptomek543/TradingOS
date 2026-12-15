import { bucketize, intervalSeconds, normalizeInterval, type Candle, type Interval } from "./types";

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

/**
 * Yahoo's own bar sizes and how much history to ask for. Other timeframes are
 * built from the largest of these that divides them (4h from 60m, 45m from 15m).
 */
const BASES: { sec: number; interval: string; range: string }[] = [
  { sec: 604800, interval: "1wk", range: "10y" },
  { sec: 86400, interval: "1d", range: "10y" },
  { sec: 3600, interval: "60m", range: "2y" },
  { sec: 1800, interval: "30m", range: "1mo" },
  { sec: 900, interval: "15m", range: "1mo" },
  { sec: 300, interval: "5m", range: "1mo" },
  { sec: 120, interval: "2m", range: "1mo" },
  { sec: 60, interval: "1m", range: "5d" },
];

/** Shorter history where it's plenty, to keep responses small. */
const RANGE_OVERRIDE: Record<string, string> = { "1h": "6mo", "1d": "5y" };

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

/**
 * Bars for a futures symbol. With `since` (unix seconds), only bars from
 * then on: used for cheap polling of the newest bars.
 */
export async function getFuturesCandles(symbol: string, interval: Interval, since?: number) {
  const iv = normalizeInterval(interval);
  const size = intervalSeconds(iv);
  const base = BASES.find((b) => size % b.sec === 0);
  if (!base) throw new UnsupportedIntervalError("Futures data starts at 1-minute bars.");

  const params: Record<string, string> = { interval: base.interval, includePrePost: "true" };
  if (since) {
    // Start a full bar back so the newest (possibly partial) bar is rebuilt whole.
    params.period1 = String(since - size - 60);
    params.period2 = String(Math.floor(Date.now() / 1000) + 60);
  } else {
    params.range = RANGE_OVERRIDE[iv] ?? base.range;
  }
  const candles = toCandles(await fetchChart(toYahooSymbol(symbol), params), base.sec);
  return size === base.sec ? candles : bucketize(candles, iv);
}

export type FuturesQuote = { symbol: string; lastPrice: number; changePercent: number };

export async function getFuturesQuote(symbol: string): Promise<FuturesQuote> {
  const r = await fetchChart(toYahooSymbol(symbol), { interval: "1d", range: "1d" });
  const last = r.meta.regularMarketPrice ?? 0;
  const prev = r.meta.chartPreviousClose ?? r.meta.previousClose ?? 0;
  return { symbol, lastPrice: last, changePercent: prev ? ((last - prev) / prev) * 100 : 0 };
}
