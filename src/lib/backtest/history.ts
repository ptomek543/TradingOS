import { fetchRange } from "../market";
import { bucketStart } from "../market/sessions";
import { NoDataFeedError, intervalSeconds, type Candle, type Interval } from "../market/types";

type Series = {
  bars: Candle[];
  /** Loaded span: bars with lo <= time < hi are all here. */
  lo: number;
  hi: number;
  queue: Promise<void>;
  loading: number;
  error: string | null;
  /** The data source has no bars this small that far back. */
  unsupported: boolean;
};

/**
 * Past bars per symbol and timeframe, loaded by date range as the replay
 * needs them and kept in memory for the session.
 */
export class History {
  private series = new Map<string, Series>();
  private listeners = new Set<() => void>();

  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  private changed() {
    this.listeners.forEach((l) => l());
  }

  private get(symbol: string, interval: Interval): Series {
    const key = `${symbol}|${interval}`;
    let s = this.series.get(key);
    if (!s) {
      s = { bars: [], lo: Infinity, hi: -Infinity, queue: Promise.resolve(), loading: 0, error: null, unsupported: false };
      this.series.set(key, s);
    }
    return s;
  }

  bars(symbol: string, interval: Interval): Candle[] {
    return this.get(symbol, interval).bars;
  }
  status(symbol: string, interval: Interval) {
    const s = this.get(symbol, interval);
    return { loading: s.loading > 0, error: s.error, unsupported: s.unsupported, lo: s.lo, hi: s.hi };
  }
  /** True when [from, to) is already loaded. */
  has(symbol: string, interval: Interval, from: number, to: number) {
    const s = this.get(symbol, interval);
    return s.lo <= from && s.hi >= Math.min(to, Date.now() / 1000);
  }

  /** Loads whatever part of [from, to) isn't loaded yet. Bar edges are rounded out to whole bars. */
  ensure(symbol: string, interval: Interval, from: number, to: number): Promise<void> {
    const s = this.get(symbol, interval);
    const size = intervalSeconds(interval);
    const realNow = Math.floor(Date.now() / 1000);
    from = bucketStart(from, interval, symbol);
    to = Math.min(bucketStart(to, interval, symbol) + size, bucketStart(realNow, interval, symbol) + size);
    if (to <= from || s.unsupported) return s.queue;

    s.queue = s.queue.then(async () => {
      const parts: [number, number][] = [];
      if (s.lo === Infinity) parts.push([from, to]);
      else {
        if (from < s.lo) parts.push([from, s.lo]);
        if (to > s.hi) parts.push([s.hi, to]);
      }
      if (!parts.length) return;
      s.loading++;
      this.changed();
      try {
        for (const [a, b] of parts) {
          const got = await fetchRange(symbol, interval, a, b);
          // The newest bar of a range ending now may still be forming: don't trust it.
          const keep = got.filter((c) => c.time >= a && c.time < b && c.time + size <= realNow);
          s.bars = merge(s.bars, keep);
          s.lo = Math.min(s.lo, a);
          s.hi = Math.max(s.hi, Math.min(b, bucketStart(realNow, interval, symbol)));
        }
        s.error = null;
      } catch (e) {
        if (e instanceof NoDataFeedError) s.unsupported = true;
        s.error = e instanceof Error ? e.message : String(e);
      } finally {
        s.loading--;
        this.changed();
      }
    });
    return s.queue;
  }
}

function merge(a: Candle[], b: Candle[]) {
  if (!a.length) return b;
  if (!b.length) return a;
  if (b[0].time >= a[a.length - 1].time + 1) return [...a, ...b];
  if (b[b.length - 1].time < a[0].time) return [...b, ...a];
  const map = new Map<number, Candle>();
  for (const c of a) map.set(c.time, c);
  for (const c of b) map.set(c.time, c);
  return [...map.values()].sort((x, y) => x.time - y.time);
}

/** Index of the first bar with time >= t. */
export function lowerBound(bars: Candle[], t: number) {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].time < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
