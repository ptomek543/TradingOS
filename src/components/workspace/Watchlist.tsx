"use client";

import { useEffect, useState } from "react";
import { getTickers, subscribeTickers, type Ticker24h } from "@/lib/market/binance";
import { DEFAULT_FUTURES, FUTURES_NAMES, getFuturesQuotes, isFutures } from "@/lib/market/futures";

// TODO: sync with the `watchlists` table for signed-in users.
export const DEFAULT_WATCHLIST = [
  ...DEFAULT_FUTURES,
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
  symbols: string[];
  active: string;
  onSelect: (symbol: string) => void;
  onChange: (symbols: string[]) => void;
};

const ROW = "grid w-full grid-cols-[1fr_auto_auto] gap-x-3 py-1.5 pl-3 pr-7 text-left text-sm";
const FUTURES_POLL_MS = 5000;

export function Watchlist({ symbols, active, onSelect, onChange }: Props) {
  const [quotes, setQuotes] = useState<Record<string, Ticker24h>>({});
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");

  const crypto = symbols.filter((s) => !isFutures(s));
  const futures = symbols.filter(isFutures);
  const cryptoKey = crypto.join(",");
  const futuresKey = futures.join(",");

  // Crypto: one snapshot, then a live ticker stream (~1 update/s per symbol).
  useEffect(() => {
    const list = cryptoKey ? cryptoKey.split(",") : [];
    if (!list.length) return;
    const put = (t: Ticker24h) => setQuotes((q) => ({ ...q, [t.symbol]: t }));
    getTickers(list)
      .then((rows) => rows.forEach(put))
      .catch(() => {});
    return subscribeTickers(list, put);
  }, [cryptoKey]);

  // Futures: Yahoo (delayed), polled.
  useEffect(() => {
    const list = futuresKey ? futuresKey.split(",") : [];
    if (!list.length) return;
    let alive = true;
    const load = () =>
      getFuturesQuotes(list)
        .then((rows) => alive && setQuotes((q) => ({ ...q, ...Object.fromEntries(rows.map((r) => [r.symbol, r])) })))
        .catch(() => {});
    load();
    const id = setInterval(load, FUTURES_POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [futuresKey]);

  const add = () => {
    const s = draft.trim().toUpperCase();
    if (s && !symbols.includes(s)) onChange([...symbols, s]);
    setDraft("");
    setAdding(false);
  };

  const row = (s: string) => {
    const t = quotes[s];
    const up = (t?.changePercent ?? 0) >= 0;
    return (
      <li key={s} className="group relative">
        <button
          onClick={() => onSelect(s)}
          title={FUTURES_NAMES[s]}
          className={`${ROW} hover:bg-[var(--hover)] ${s === active ? "bg-[var(--hover)]" : ""}`}
        >
          <span className="truncate font-medium">{s}</span>
          <span className="text-right tabular-nums">{t ? formatPrice(t.lastPrice) : "—"}</span>
          <span className="w-14 text-right tabular-nums" style={{ color: up ? "var(--up)" : "var(--down)" }}>
            {t ? `${up ? "+" : ""}${t.changePercent.toFixed(2)}%` : ""}
          </span>
        </button>
        <button
          title={`Remove ${s}`}
          onClick={() => onChange(symbols.filter((x) => x !== s))}
          className="absolute right-1.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-xs text-[var(--muted)] opacity-0 hover:bg-[var(--border)] hover:text-[var(--text)] group-hover:opacity-100"
        >
          ✕
        </button>
      </li>
    );
  };

  return (
    <aside className="flex w-64 shrink-0 flex-col border-l border-[var(--border)] bg-[var(--panel)]">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-2">
        <span className="text-sm font-semibold">Watchlist</span>
        <div className="flex gap-1">
          <button
            title="Add symbol"
            onClick={() => setAdding((a) => !a)}
            className="flex h-6 w-6 items-center justify-center rounded text-base text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]"
          >
            +
          </button>
          <button
            title="Reset to the default list"
            onClick={() => confirm("Reset the watchlist to the default symbols?") && onChange(DEFAULT_WATCHLIST)}
            className="flex h-6 w-6 items-center justify-center rounded text-sm text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]"
          >
            ↺
          </button>
        </div>
      </div>

      {adding && (
        <form
          className="border-b border-[var(--border)] px-3 py-2"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setAdding(false)}
            placeholder="e.g. NQ1!, MGC1!, ETHUSDT"
            className="w-full rounded bg-[var(--hover)] px-2 py-1 text-sm uppercase outline-none ring-[var(--accent)] focus:ring-1"
          />
          <p className="mt-1 text-[11px] text-[var(--muted)]">Futures end in 1! (CME, delayed). Others are Binance pairs.</p>
        </form>
      )}

      <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 py-1.5 pl-3 pr-7 text-[11px] uppercase tracking-wide text-[var(--muted)]">
        <span>Symbol</span>
        <span className="text-right">Last</span>
        <span className="w-14 text-right">Chg%</span>
      </div>
      <ul className="flex-1 overflow-y-auto">
        {futures.length > 0 && <SectionHeader>Futures · 10 min delayed</SectionHeader>}
        {futures.map(row)}
        {crypto.length > 0 && <SectionHeader>Crypto</SectionHeader>}
        {crypto.map(row)}
        {!symbols.length && <li className="px-3 py-4 text-sm text-[var(--muted)]">Empty. Use + to add symbols.</li>}
      </ul>
    </aside>
  );
}

function SectionHeader({ children }: { children: React.ReactNode }) {
  return (
    <li className="border-y border-[var(--border)] bg-[var(--bg)] px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
      {children}
    </li>
  );
}

export function formatPrice(n: number) {
  if (n >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (n >= 1) return n.toFixed(2);
  return n.toPrecision(4);
}
