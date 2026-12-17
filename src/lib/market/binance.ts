import { bucketizeFor } from "./sessions";
import { intervalSeconds, normalizeInterval, type Candle, type Interval } from "./types";

// Public market-data mirror: no API key needed, and it works in regions where
// api.binance.com is blocked. Full history down to 1-second bars.
const REST = "https://data-api.binance.vision/api/v3";

/** Binance's REST page size for klines. */
const PAGE = 1000;
/** Requests in flight at once. */
const PARALLEL = 6;

type RawKline = [number, string, string, string, string, string, ...unknown[]];

function toCandle(k: RawKline): Candle {
  return {
    time: Math.floor(k[0] / 1000),
    open: Number(k[1]),
    high: Number(k[2]),
    low: Number(k[3]),
    close: Number(k[4]),
    volume: Number(k[5]),
  };
}

async function fetchKlines(params: Record<string, string | number>): Promise<Candle[]> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const res = await fetch(`${REST}/klines?${qs}`);
  if (!res.ok) throw new Error(`Binance ${res.status}: ${await res.text()}`);
  return ((await res.json()) as RawKline[]).map(toCandle);
}

/** Intervals Binance serves directly, by length in seconds. */
const NATIVE: [string, number][] = [
  ["1w", 604800],
  ["3d", 259200],
  ["1d", 86400],
  ["12h", 43200],
  ["8h", 28800],
  ["6h", 21600],
  ["4h", 14400],
  ["2h", 7200],
  ["1h", 3600],
  ["30m", 1800],
  ["15m", 900],
  ["5m", 300],
  ["3m", 180],
  ["1m", 60],
];

/** Runs `jobs` with at most PARALLEL in flight. */
async function pool<T>(jobs: (() => Promise<T>)[]): Promise<T[]> {
  const out: T[] = new Array(jobs.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, jobs.length) }, async () => {
      while (next < jobs.length) {
        const i = next++;
        out[i] = await jobs[i]();
      }
    }),
  );
  return out;
}

/** Bars between `from` and `to` (unix seconds), built from the largest native interval that divides `interval`. */
export async function getCryptoRange(symbol: string, interval: Interval, from: number, to: number): Promise<Candle[]> {
  const iv = normalizeInterval(interval);
  const size = intervalSeconds(iv);
  const [base, baseSec] = NATIVE.find(([, sec]) => size % sec === 0) ?? ["1m", 60];
  to = Math.min(to, Math.floor(Date.now() / 1000));
  if (to <= from) return [];
  const span = PAGE * baseSec;
  const jobs: (() => Promise<Candle[]>)[] = [];
  for (let a = from; a < to; a += span) {
    const startTime = Math.floor(a) * 1000;
    const endTime = Math.min(to, a + span) * 1000 - 1;
    jobs.push(() => fetchKlines({ symbol, interval: base, startTime, endTime, limit: PAGE }));
  }
  const byTime = new Map<number, Candle>();
  for (const page of await pool(jobs)) for (const c of page) byTime.set(c.time, c);
  const candles = [...byTime.values()].sort((a, b) => a.time - b.time);
  return base === iv ? candles : bucketizeFor(symbol, candles, iv);
}
