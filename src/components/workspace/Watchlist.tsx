"use client";

import { useEffect, useState } from "react";
import { getTickers, type Ticker24h } from "@/lib/market/binance";

// TODO: load from the `watchlists` table for signed-in users.
export const DEFAULT_WATCHLIST = [
  "BTCUSDT",
  "ETHUSDT",
  "SOLUSDT",
  "BNBUSDT",
  "XRPUSDT",
  "DOGEUSDT",
  "ADAUSDT",
  "AVAXUSDT",
  "LINKUSDT",
];

type Props = {
  active: string;
  onSelect: (symbol: string) => void;
};

export function Watchlist({ active, onSelect }: Props) {
  const [tickers, setTickers] = useState<Record<string, Ticker24h>>({});

  useEffect(() => {
    let alive = true;
    const load = () =>
      getTickers(DEFAULT_WATCHLIST)
        .then((rows) => {
          if (alive) setTickers(Object.fromEntries(rows.map((r) => [r.symbol, r])));
        })
        .catch(() => {});
    load();
    const id = setInterval(load, 10_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  return (
    <aside className="flex w-64 shrink-0 flex-col border-l border-[#2a2e39] bg-[#0f131a]">
      <div className="flex items-center justify-between border-b border-[#2a2e39] px-3 py-2">
        <span className="text-sm font-semibold text-[#d1d4dc]">Watchlist</span>
      </div>
      <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 px-3 py-1.5 text-[11px] uppercase tracking-wide text-[#787b86]">
        <span>Symbol</span>
        <span className="text-right">Last</span>
        <span className="w-14 text-right">Chg%</span>
      </div>
      <ul className="flex-1 overflow-y-auto">
        {DEFAULT_WATCHLIST.map((s) => {
          const t = tickers[s];
          const up = (t?.changePercent ?? 0) >= 0;
          return (
            <li key={s}>
              <button
                onClick={() => onSelect(s)}
                className={`grid w-full grid-cols-[1fr_auto_auto] gap-x-3 px-3 py-1.5 text-left text-sm hover:bg-[#1e222d] ${
                  s === active ? "bg-[#1e222d]" : ""
                }`}
              >
                <span className="font-medium text-[#d1d4dc]">{s}</span>
                <span className="text-right tabular-nums text-[#d1d4dc]">
                  {t ? formatPrice(t.lastPrice) : "—"}
                </span>
                <span
                  className={`w-14 text-right tabular-nums ${up ? "text-[#26a69a]" : "text-[#ef5350]"}`}
                >
                  {t ? `${up ? "+" : ""}${t.changePercent.toFixed(2)}%` : ""}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

export function formatPrice(n: number) {
  if (n >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (n >= 1) return n.toFixed(2);
  return n.toPrecision(4);
}
