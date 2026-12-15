import { INTERVAL_SECONDS, secondsOf, type Candle, type Interval, type MarketDataProvider } from "./types";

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

/** Folds 1-second bars (sorted by time) into one bar starting at `bucket`. */
function merge(bucket: number, secs: Candle[]): Candle {
  const first = secs[0];
  const bar: Candle = { ...first, time: bucket };
  for (const s of secs.slice(1)) {
    bar.high = Math.max(bar.high, s.high);
    bar.low = Math.min(bar.low, s.low);
    bar.close = s.close;
    bar.volume += s.volume;
  }
  return bar;
}

/** Start of the bar containing `t` (unix seconds). Binance weeks start on Monday. */
function barStart(t: number, interval: Interval) {
  const size = INTERVAL_SECONDS[interval];
  if (interval === "1w") {
    const MONDAY = 4 * 86400; // the epoch was a Thursday
    return Math.floor((t - MONDAY) / size) * size + MONDAY;
  }
  return Math.floor(t / size) * size;
}

/** Newest bar of the last history load, so the live stream continues it. */
const lastBars = new Map<string, Candle>();

async function getSecondCandles(symbol: string, size: number, limit: number): Promise<Candle[]> {
  // Binance only offers 1s klines below one minute, so 5s/15s bars are built from them.
  const pages = Math.ceil((limit * size) / PAGE);
  const now = Date.now();
  const results = await Promise.all(
    Array.from({ length: pages }, (_, p) => {
      const endTime = now - p * PAGE * 1000;
      return fetchKlines({
        symbol,
        interval: "1s",
        startTime: endTime - PAGE * 1000 + 1,
        endTime,
        limit: PAGE,
      });
    }),
  );

  const bySecond = new Map<number, Candle>();
  for (const page of results) for (const c of page) bySecond.set(c.time, c);
  const secs = [...bySecond.values()].sort((a, b) => a.time - b.time);

  const groups = new Map<number, Candle[]>();
  for (const s of secs) {
    const bucket = Math.floor(s.time / size) * size;
    const g = groups.get(bucket);
    if (g) g.push(s);
    else groups.set(bucket, [s]);
  }
  return [...groups].map(([bucket, g]) => merge(bucket, g)).slice(-limit);
}

/**
 * Live bars built from every trade (aggTrade), so the chart moves tick by
 * tick instead of on Binance's ~1-2s kline pushes. For minute-and-up
 * intervals the kline stream is also used to correct volume and any trades
 * missed while connecting.
 */
function subscribeLive(symbol: string, interval: Interval, onCandle: (c: Candle) => void) {
  const s = symbol.toLowerCase();
  const sub = secondsOf(interval) !== null;
  const streams = sub ? [`${s}@aggTrade`] : [`${s}@aggTrade`, `${s}@kline_${interval}`];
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

  async getCandles(symbol, interval, limit = 500) {
    const size = secondsOf(interval);
    const bars = size
      ? await getSecondCandles(symbol, size, limit)
      : await fetchKlines({ symbol, interval, limit });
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
