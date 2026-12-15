import { NoDataFeedError, type Candle, type MarketDataProvider } from "./types";

/**
 * CME futures (continuous front-month, TradingView-style "1!" symbols).
 *
 * Data comes from Yahoo Finance through our own API routes: free, but delayed
 * ~10 minutes and 1-minute bars at the finest. Real-time CME data needs a paid
 * feed (Databento, Rithmic, the Tradovate/NinjaTrader API, ...); swap it in here.
 */
export const DEFAULT_FUTURES = ["NQ1!", "MNQ1!", "ES1!", "MES1!", "YM1!", "RTY1!", "CL1!", "GC1!"];

export const FUTURES_NAMES: Record<string, string> = {
  "NQ1!": "E-mini Nasdaq-100",
  "MNQ1!": "Micro E-mini Nasdaq-100",
  "ES1!": "E-mini S&P 500",
  "MES1!": "Micro E-mini S&P 500",
  "YM1!": "E-mini Dow",
  "MYM1!": "Micro E-mini Dow",
  "RTY1!": "E-mini Russell 2000",
  "M2K1!": "Micro E-mini Russell 2000",
  "CL1!": "Crude Oil",
  "MCL1!": "Micro Crude Oil",
  "GC1!": "Gold",
  "MGC1!": "Micro Gold",
  "SI1!": "Silver",
  "NG1!": "Natural Gas",
  "ZB1!": "30-Year T-Bond",
  "ZN1!": "10-Year T-Note",
  "6E1!": "Euro FX",
};

export function isFutures(symbol: string) {
  return symbol.endsWith("1!");
}

/** How often to ask for new bars. The data is ~10 min behind anyway. */
const POLL_MS = 3000;

async function fetchCandles(symbol: string, interval: string, since?: number): Promise<Candle[]> {
  const qs = new URLSearchParams({ symbol, interval });
  if (since) qs.set("since", String(since));
  const res = await fetch(`/api/market/futures/candles?${qs}`, { cache: "no-store" });
  const body = await res.json();
  if (res.status === 422) {
    throw new NoDataFeedError(`${body.error} Switch to 1m or higher for ${symbol}.`);
  }
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as Candle[];
}

export const futures: MarketDataProvider = {
  id: "futures",
  label: "CME · 10 min delayed",

  getCandles(symbol, interval) {
    return fetchCandles(symbol, interval);
  },

  subscribe(symbol, interval, onCandle) {
    let lastTime = 0;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const poll = async () => {
      try {
        const since = lastTime || Math.floor(Date.now() / 1000) - 3 * 3600;
        const bars = await fetchCandles(symbol, interval, since);
        if (stopped) return;
        for (const c of bars) {
          if (c.time >= lastTime) {
            lastTime = c.time;
            onCandle(c);
          }
        }
      } catch {
        // Keep polling; a missed poll is fine.
      }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);

    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  },
};

export type FuturesQuote = { symbol: string; lastPrice: number; changePercent: number };

export async function getFuturesQuotes(symbols: string[]): Promise<FuturesQuote[]> {
  if (!symbols.length) return [];
  const res = await fetch(`/api/market/futures/quotes?symbols=${encodeURIComponent(symbols.join(","))}`, {
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
