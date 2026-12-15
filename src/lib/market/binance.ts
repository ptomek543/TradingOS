import {
  barStart,
  bucketize,
  intervalSeconds,
  normalizeInterval,
  type Candle,
  type Interval,
  type MarketDataProvider,
} from "./types";

// Public market-data mirrors: no API key needed, and they work in regions where
// api.binance.com is blocked.
const REST = "https://data-api.binance.vision/api/v3";
const WS = "wss://data-stream.binance.vision/ws";

/** Binance's REST page size for klines. */
const PAGE = 1000;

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

/** Newest bar of the last history load, so the live stream continues it. */
const lastBars = new Map<string, Candle>();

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
  ["1s", 1],
];
const isNative = (iv: Interval) => NATIVE.some(([n]) => n === iv);

/** Most requests one history load may make when building bars from smaller ones. */
const MAX_PAGES = 12;

/** `total` bars of a native interval, newest last, fetched in parallel pages. */
async function fetchPaged(symbol: string, base: string, baseSec: number, total: number) {
  const pages = Math.min(MAX_PAGES, Math.ceil(total / PAGE));
  const now = Date.now();
  const span = PAGE * baseSec * 1000;
  const results = await Promise.all(
    Array.from({ length: pages }, (_, p) => {
      const endTime = now - p * span;
      return fetchKlines({ symbol, interval: base, startTime: endTime - span + 1, endTime, limit: PAGE });
    }),
  );
  const byTime = new Map<number, Candle>();
  for (const page of results) for (const c of page) byTime.set(c.time, c);
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

async function getCandles(symbol: string, interval: Interval, limit = PAGE): Promise<Candle[]> {
  const iv = normalizeInterval(interval);
  if (isNative(iv) && iv !== "1s") return fetchKlines({ symbol, interval: iv, limit });

  // Not offered by Binance (e.g. 5s, 10m, 45m): build from the largest native
  // interval that divides it.
  const size = intervalSeconds(iv);
  const [base, baseSec] = NATIVE.find(([, sec]) => size % sec === 0)!;
  const ratio = size / baseSec;
  const bars = Math.min(limit, Math.floor((MAX_PAGES * PAGE) / ratio));
  const raw = await fetchPaged(symbol, base, baseSec, bars * ratio);
  return bucketize(raw, iv).slice(-bars);
}

/**
 * Live bars built from every trade (aggTrade), so the chart moves tick by
 * tick instead of on Binance's ~1-2s kline pushes. For minute-and-up
 * intervals the kline stream is also used to correct volume and any trades
 * missed while connecting.
 */
function subscribeLive(symbol: string, interval: Interval, onCandle: (c: Candle) => void) {
  const s = symbol.toLowerCase();
  const iv = normalizeInterval(interval);
  // Binance has kline streams only for its own intervals (and not 1s here).
  const klines = isNative(iv) && iv !== "1s";
  const streams = klines ? [`${s}@aggTrade`, `${s}@kline_${iv}`] : [`${s}@aggTrade`];
  const ws = new WebSocket(`${WS.replace(/\/ws$/, "/stream")}?streams=${streams.join("/")}`);

  let bar: Candle | null = lastBars.has(`${symbol}|${interval}`)
    ? { ...lastBars.get(`${symbol}|${interval}`)! }
    : null;
  let lastTradeMs = 0;

  ws.onmessage = (ev) => {
    const { data } = JSON.parse(ev.data as string);
    if (data.e === "aggTrade") {
      const price = Number(data.p);
      const qty = Number(data.q);
      lastTradeMs = Math.max(lastTradeMs, data.T);
      const start = barStart(Math.floor(data.T / 1000), interval);
      if (bar && start < bar.time) return;
      if (!bar || start > bar.time) {
        bar = { time: start, open: price, high: price, low: price, close: price, volume: qty };
      } else {
        bar.high = Math.max(bar.high, price);
        bar.low = Math.min(bar.low, price);
        bar.close = price;
        bar.volume += qty;
      }
      onCandle({ ...bar });
    } else if (data.e === "kline") {
      const k = data.k;
      const time = Math.floor(k.t / 1000);
      if (bar && time < bar.time) return;
      const fromKline: Candle = {
        time,
        open: Number(k.o),
        high: Number(k.h),
        low: Number(k.l),
        close: Number(k.c),
        volume: Number(k.v),
      };
      if (bar && time === bar.time && data.E < lastTradeMs) {
        // The kline is older than our last trade: keep the newer close.
        fromKline.close = bar.close;
        fromKline.high = Math.max(fromKline.high, bar.high);
        fromKline.low = Math.min(fromKline.low, bar.low);
      }
      bar = fromKline;
      onCandle({ ...bar });
    }
  };
  return () => ws.close();
}

export const binance: MarketDataProvider = {
  id: "binance",
  label: "Binance",

  async getCandles(symbol, interval, limit) {
    const bars = await getCandles(symbol, interval, limit);
    const last = bars.at(-1);
    if (last) lastBars.set(`${symbol}|${interval}`, last);
    return bars;
  },

  subscribe: subscribeLive,
};

export type Ticker24h = {
  symbol: string;
  lastPrice: number;
  changePercent: number;
};

export async function getTickers(symbols: string[]): Promise<Ticker24h[]> {
  const param = encodeURIComponent(JSON.stringify(symbols));
  const res = await fetch(`${REST}/ticker/24hr?symbols=${param}&type=MINI`);
  if (!res.ok) throw new Error(`Binance ${res.status}`);
  const rows = (await res.json()) as {
    symbol: string;
    lastPrice: string;
    openPrice: string;
  }[];
  return rows.map((r) => {
    const last = Number(r.lastPrice);
    const open = Number(r.openPrice);
    return {
      symbol: r.symbol,
      lastPrice: last,
      changePercent: open ? ((last - open) / open) * 100 : 0,
    };
  });
}

/** Streams 24h ticker updates (about once a second per symbol). */
export function subscribeTickers(symbols: string[], onTicker: (t: Ticker24h) => void) {
  if (!symbols.length) return () => {};
  const streams = symbols.map((s) => `${s.toLowerCase()}@miniTicker`).join("/");
  const ws = new WebSocket(`${WS.replace(/\/ws$/, "/stream")}?streams=${streams}`);
  ws.onmessage = (ev) => {
    const { data } = JSON.parse(ev.data as string);
    const last = Number(data.c);
    const open = Number(data.o);
    onTicker({ symbol: data.s, lastPrice: last, changePercent: open ? ((last - open) / open) * 100 : 0 });
  };
  return () => ws.close();
}
