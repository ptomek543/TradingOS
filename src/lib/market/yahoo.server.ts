import { bucketizeFor } from "./sessions";
import { intervalLabel, intervalSeconds, normalizeInterval, type Candle, type Interval } from "./types";

/**
 * CME futures history from Yahoo Finance's public chart endpoint: free, no
 * key. 1-minute bars go back 30 days, 5–30 minute bars 60 days, hourly bars
 * 2 years, daily bars decades.
 * Called from our own API routes because Yahoo blocks browser (CORS) requests.
 */
const BASE = "https://query1.finance.yahoo.com/v8/finance/chart";

/** "NQ1!" (TradingView continuous contract) -> "NQ=F" (Yahoo). */
export function toYahooSymbol(symbol: string) {
  return symbol.replace(/1!$/, "") + "=F";
}

/**
 * Yahoo's own bar sizes. Other timeframes are built from the largest of these
 * that divides them (4h from 60m, 45m from 15m, weeks from days).
 */
const BASES: { sec: number; interval: string }[] = [
  { sec: 86400, interval: "1d" },
  { sec: 3600, interval: "60m" },
  { sec: 1800, interval: "30m" },
  { sec: 900, interval: "15m" },
  { sec: 300, interval: "5m" },
  { sec: 120, interval: "2m" },
  { sec: 60, interval: "1m" },
];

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

const DAY = 86400;
/** How far back Yahoo keeps each intraday bar size, and how much one request may span. */
const LIMITS: Record<string, { maxAge: number; perRequest: number }> = {
  "1m": { maxAge: 29.5 * DAY, perRequest: 7 * DAY },
  "2m": { maxAge: 59.5 * DAY, perRequest: 60 * DAY },
  "5m": { maxAge: 59.5 * DAY, perRequest: 60 * DAY },
  "15m": { maxAge: 59.5 * DAY, perRequest: 60 * DAY },
  "30m": { maxAge: 59.5 * DAY, perRequest: 60 * DAY },
  "60m": { maxAge: 729 * DAY, perRequest: 729 * DAY },
};

/** Bar sizes the free data has for `from` (unix seconds), finest first. */
export function availableBases(from: number) {
  const now = Date.now() / 1000;
  return BASES.filter((b) => !LIMITS[b.interval] || from >= now - LIMITS[b.interval].maxAge).reverse();
}

/**
 * Bars of a futures symbol between `from` and `to` (unix seconds), built from
 * the largest Yahoo bar size that divides `interval` and goes back that far.
 */
export async function getFuturesRange(symbol: string, interval: Interval, from: number, to: number) {
  const iv = normalizeInterval(interval);
  const size = intervalSeconds(iv);
  const now = Math.floor(Date.now() / 1000);
  to = Math.min(to, now + 60);
  if (to <= from) return [];
  const base = availableBases(from)
    .reverse()
    .find((b) => size % b.sec === 0);
  if (!base) {
    const finest = availableBases(from)[0];
    throw new UnsupportedIntervalError(
      `The free futures data has no ${intervalLabel(iv)} bars that far back. ` +
        `For this date pick ${intervalLabel(finest ? secToInterval(finest.sec) : "1d")} or higher.`,
    );
  }
  const span = LIMITS[base.interval]?.perRequest ?? to - from;
  const windows: [number, number][] = [];
  for (let a = from; a < to; a += span) windows.push([a, Math.min(to, a + span)]);
  const parts = await Promise.all(
    windows.map(([a, b]) =>
      fetchChart(toYahooSymbol(symbol), {
        interval: base.interval,
        includePrePost: "true",
        period1: String(Math.floor(a)),
        period2: String(Math.ceil(b)),
      })
        .then((r) => toCandles(r, base.sec))
        .catch((e: unknown) => {
          // A window with no trading (a holiday weekend) comes back as an error.
          if (e instanceof Error && /no data/i.test(e.message)) return [];
          throw e;
        }),
    ),
  );
  const byTime = new Map<number, Candle>();
  for (const part of parts) for (const c of part) if (c.time >= from && c.time < to) byTime.set(c.time, c);
  const candles = [...byTime.values()].sort((a, b) => a.time - b.time);
  return bucketizeFor(symbol, candles, iv);
}

const secToInterval = (sec: number) => normalizeInterval(`${sec / 60}m`);
