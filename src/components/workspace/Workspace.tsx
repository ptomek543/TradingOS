"use client";

import { useCallback, useState } from "react";
import { PriceChart } from "@/components/chart/PriceChart";
import { UserMenu } from "@/components/auth/UserMenu";
import { INTERVALS, type Candle, type Interval } from "@/lib/market/types";
import { Watchlist, formatPrice } from "./Watchlist";

// Placeholders for the drawing toolbar — wired up in a later iteration.
const TOOLS = [
  { id: "cursor", label: "Cursor", icon: "↖" },
  { id: "trendline", label: "Trend line", icon: "╱" },
  { id: "hline", label: "Horizontal line", icon: "─" },
  { id: "fib", label: "Fib retracement", icon: "≡" },
  { id: "rect", label: "Rectangle", icon: "▭" },
  { id: "text", label: "Text", icon: "T" },
  { id: "measure", label: "Measure", icon: "⇕" },
];

export function Workspace() {
  const [symbol, setSymbol] = useState("BTCUSDT");
  const [interval, setTimeframe] = useState<Interval>("1h");
  const [draft, setDraft] = useState("BTCUSDT");
  const [last, setLast] = useState<Candle | null>(null);
  const [tool, setTool] = useState("cursor");

  const selectSymbol = useCallback((s: string) => {
    setSymbol(s);
    setDraft(s);
    setLast(null);
  }, []);

  const change = last ? last.close - last.open : 0;

  return (
    <div className="flex h-screen flex-col bg-[#0b0e14] text-[#d1d4dc]">
      {/* Top bar */}
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-[#2a2e39] px-3">
        <span className="mr-2 font-bold tracking-tight text-white">
          Trading<span className="text-[#2962ff]">OS</span>
        </span>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const s = draft.trim().toUpperCase();
            if (s) selectSymbol(s);
          }}
        >
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Symbol, e.g. ETHUSDT"
            className="w-40 rounded bg-[#1e222d] px-2 py-1 text-sm uppercase outline-none ring-[#2962ff] focus:ring-1"
          />
        </form>

        <div className="flex items-center gap-0.5 border-l border-[#2a2e39] pl-3">
          {INTERVALS.map((i) => (
            <button
              key={i.value}
              onClick={() => setTimeframe(i.value)}
              className={`rounded px-2 py-1 text-sm hover:bg-[#1e222d] ${
                interval === i.value ? "text-[#2962ff]" : "text-[#b2b5be]"
              }`}
            >
              {i.label}
            </button>
          ))}
        </div>

        <div className="ml-auto">
          <UserMenu />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Drawing tools */}
        <nav className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-[#2a2e39] py-2">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              title={t.label}
              onClick={() => setTool(t.id)}
              className={`flex h-9 w-9 items-center justify-center rounded text-lg hover:bg-[#1e222d] ${
                tool === t.id ? "text-[#2962ff]" : "text-[#b2b5be]"
              }`}
            >
              {t.icon}
            </button>
          ))}
        </nav>

        {/* Chart */}
        <main className="relative min-w-0 flex-1">
          <div className="pointer-events-none absolute left-3 top-2 z-10 flex items-baseline gap-3 text-sm">
            <span className="font-semibold text-white">{symbol}</span>
            <span className="text-[#787b86]">{interval} · Binance</span>
            {last && (
              <span className="tabular-nums text-[#b2b5be]">
                O {formatPrice(last.open)} H {formatPrice(last.high)} L {formatPrice(last.low)} C{" "}
                <span className={change >= 0 ? "text-[#26a69a]" : "text-[#ef5350]"}>
                  {formatPrice(last.close)}
                </span>
              </span>
            )}
          </div>
          <PriceChart symbol={symbol} interval={interval} onLastPrice={setLast} />
        </main>

        <Watchlist active={symbol} onSelect={selectSymbol} />
      </div>
    </div>
  );
}
