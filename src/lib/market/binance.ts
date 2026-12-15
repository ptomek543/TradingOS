import type { Candle, Interval, MarketDataProvider } from "./types";

// Public market-data mirrors: no API key needed, and they work in regions where
// api.binance.com is blocked.
const REST = "https://data-api.binance.vision/api/v3";
const WS = "wss://data-stream.binance.vision/ws";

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

export const binance: MarketDataProvider = {
  id: "binance",

  async getCandles(symbol, interval, limit = 500) {
    const url = `${REST}/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Binance ${res.status}: ${await res.text()}`);
    const rows = (await res.json()) as RawKline[];
    return rows.map(toCandle);
  },

  subscribe(symbol, interval: Interval, onCandle) {
    const ws = new WebSocket(`${WS}/${symbol.toLowerCase()}@kline_${interval}`);
    ws.onmessage = (ev) => {
      const { k } = JSON.parse(ev.data as string);
      onCandle({
        time: Math.floor(k.t / 1000),
        open: Number(k.o),
        high: Number(k.h),
        low: Number(k.l),
        close: Number(k.c),
        volume: Number(k.v),
      });
    };
    return () => ws.close();
  },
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
