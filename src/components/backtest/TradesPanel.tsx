"use client";

import { useState } from "react";
import { openPnl, type Ledger, type Trade } from "@/lib/backtest/engine";
import { computeStats } from "@/lib/backtest/stats";
import { duration, formatPrice, money, qtyText } from "@/lib/format";
import { formatDateTime } from "@/lib/time";

type Tab = "positions" | "orders" | "history" | "stats" | "log";

type Props = {
  ledger: Ledger;
  startBalance: number;
  timeZone: string;
  onClose: (id: string, share?: number) => void;
  onCloseAll: () => void;
  onBreakEven: (id: string) => void;
  onCancel: (id: string) => void;
  onCancelAll: () => void;
  onNote: (id: string, note: string) => void;
  onSelectSymbol: (symbol: string) => void;
  height: number;
  onCollapse: () => void;
};

const pnlColor = (n: number) => (n > 0 ? "#30d158" : n < 0 ? "#ff6961" : undefined);

/** Bottom panel: open positions, pending orders, the trade journal and statistics. */
export function TradesPanel(p: Props) {
  const [tab, setTab] = useState<Tab>("positions");
  const l = p.ledger;
  const when = (t: number) => formatDateTime(t * 1000, p.timeZone);

  const tabs: [Tab, string][] = [
    ["positions", `Positions${l.open.length ? ` (${l.open.length})` : ""}`],
    ["orders", `Orders${l.orders.length ? ` (${l.orders.length})` : ""}`],
    ["history", `History (${l.closed.length})`],
    ["stats", "Stats"],
    ["log", "Account log"],
  ];

  return (
    <section className="flex shrink-0 flex-col border-t border-[var(--border)] bg-[var(--panel)]" style={{ height: p.height }}>
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-[var(--border)] px-2 text-xs">
        {tabs.map(([v, label]) => (
          <button
            key={v}
            onClick={() => setTab(v)}
            className={`h-full px-2 ${tab === v ? "border-b-2 border-[var(--accent)] text-[var(--text)]" : "text-[var(--muted)] hover:text-[var(--text)]"}`}
          >
            {label}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-1">
          {tab === "positions" && l.open.length > 0 && (
            <SmallButton onClick={p.onCloseAll} danger>
              Close all
            </SmallButton>
          )}
          {tab === "orders" && l.orders.length > 0 && (
            <SmallButton onClick={p.onCancelAll} danger>
              Cancel all
            </SmallButton>
          )}
          <SmallButton onClick={p.onCollapse}>▾ Hide</SmallButton>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === "positions" && (
          <Table
            empty="No open positions."
            head={["Symbol", "Side", "Size", "Entry", "Price", "Stop", "Target", "Open P&L", "Opened", ""]}
            rows={l.open.map((t) => {
              const price = l.lastPrice[t.symbol] ?? t.entry;
              const pnl = openPnl(t, price) - t.commission;
              return [
                <SymbolLink key="s" symbol={t.symbol} onClick={p.onSelectSymbol} />,
                <SideTag key="d" side={t.side} />,
                qtyText(t.qty),
                formatPrice(t.entry, t.symbol),
                formatPrice(price, t.symbol),
                t.sl !== undefined ? formatPrice(t.sl, t.symbol) : "—",
                t.tp !== undefined ? formatPrice(t.tp, t.symbol) : "—",
                <span key="p" style={{ color: pnlColor(pnl) }}>
                  {money(pnl, true)}
                </span>,
                when(t.entryTime),
                <div key="a" className="flex justify-end gap-1">
                  <SmallButton onClick={() => p.onBreakEven(t.id)} title="Move the stop to the entry price">
                    BE
                  </SmallButton>
                  {t.qty > 1 || !Number.isInteger(t.qty) ? (
                    <SmallButton onClick={() => p.onClose(t.id, 0.5)} title="Close half">
                      ½
                    </SmallButton>
                  ) : null}
                  <SmallButton onClick={() => p.onClose(t.id)} danger>
                    Close
                  </SmallButton>
                </div>,
              ];
            })}
          />
        )}
        {tab === "orders" && (
          <Table
            empty="No pending orders. Use Limit or Stop in the order ticket, or right-click the chart."
            head={["Symbol", "Order", "Size", "Price", "Stop", "Target", "Placed", ""]}
            rows={l.orders.map((o) => [
              <SymbolLink key="s" symbol={o.symbol} onClick={p.onSelectSymbol} />,
              <span key="o">
                <SideTag side={o.side} /> {o.type}
              </span>,
              qtyText(o.qty),
              formatPrice(o.price, o.symbol),
              o.sl !== undefined ? formatPrice(o.sl, o.symbol) : "—",
              o.tp !== undefined ? formatPrice(o.tp, o.symbol) : "—",
              when(o.createdAt),
              <div key="a" className="flex justify-end">
                <SmallButton onClick={() => p.onCancel(o.id)} danger>
                  Cancel
                </SmallButton>
              </div>,
            ])}
          />
        )}
        {tab === "history" && <History trades={l.closed} when={when} onNote={p.onNote} />}
        {tab === "stats" && <Stats ledger={l} startBalance={p.startBalance} timeZone={p.timeZone} />}
        {tab === "log" && (
          <ul className="divide-y divide-[var(--border)] text-xs">
            {[...l.events].reverse().map((e, i) => (
              <li key={i} className="flex gap-3 px-3 py-1.5">
                <span className="w-40 shrink-0 text-[var(--muted)]">{when(e.at)}</span>
                <span
                  style={{
                    color: e.kind === "fail" ? "#ff6961" : e.kind === "pass" ? "#30d158" : e.kind === "warn" ? "#f7a600" : undefined,
                  }}
                >
                  {e.text}
                </span>
              </li>
            ))}
            {!l.events.length && <li className="px-3 py-3 text-[var(--muted)]">Rule events (daily limits, auto-closes, pass/fail) show up here.</li>}
          </ul>
        )}
      </div>
    </section>
  );
}

const REASON: Record<string, string> = {
  tp: "Target",
  sl: "Stop",
  manual: "Closed",
  reduce: "Reduced",
  flat: "4:45 PM close",
  dll: "Daily limit",
  mll: "Max loss",
  end: "Session end",
};

function History({ trades, when, onNote }: { trades: Trade[]; when: (t: number) => string; onNote: (id: string, note: string) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <Table
      empty="No closed trades yet."
      head={["Symbol", "Side", "Size", "Entry", "Exit", "Exit by", "Gross", "Fees", "Net", "R", "Held", "Opened", "Notes"]}
      rows={[...trades].reverse().map((t) => [
        t.symbol,
        <SideTag key="d" side={t.side} />,
        qtyText(t.qty),
        formatPrice(t.entry, t.symbol),
        formatPrice(t.exit!, t.symbol),
        REASON[t.exitReason ?? "manual"],
        money(t.gross ?? 0),
        money(-t.commission),
        <span key="n" style={{ color: pnlColor(t.pnl ?? 0) }}>
          {money(t.pnl ?? 0, true)}
        </span>,
        t.risk ? `${((t.pnl ?? 0) / t.risk).toFixed(2)}R` : "—",
        duration((t.exitTime ?? t.entryTime) - t.entryTime),
        when(t.entryTime),
        editing === t.id ? (
          <input
            key="e"
            autoFocus
            defaultValue={t.note ?? ""}
            onBlur={(e) => {
              onNote(t.id, e.target.value);
              setEditing(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            className="w-48 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-1 outline-none"
          />
        ) : (
          <button key="e" onClick={() => setEditing(t.id)} className="max-w-48 truncate text-left text-[var(--muted)] hover:text-[var(--text)]">
            {t.note || "+ note"}
          </button>
        ),
      ])}
    />
  );
}

function Stats({ ledger, startBalance, timeZone }: { ledger: Ledger; startBalance: number; timeZone: string }) {
  // Not memoized: the engine appends to `closed` in place, and a few hundred trades are cheap.
  const s = computeStats(ledger.closed, startBalance, timeZone);
  if (!s.count) return <div className="px-3 py-3 text-xs text-[var(--muted)]">Stats appear after your first closed trade.</div>;
  const cards: [string, string, string?][] = [
    ["Net P&L", money(s.net, true), pnlColor(s.net)],
    ["Trades", `${s.count} (${s.wins}W / ${s.losses}L / ${s.breakeven}BE)`],
    ["Win rate", `${(s.winRate * 100).toFixed(1)}%`],
    ["Profit factor", isFinite(s.profitFactor) ? s.profitFactor.toFixed(2) : "∞"],
    ["Expectancy", `${money(s.expectancy, true)} / trade`],
    ["Avg win / loss", `${money(s.avgWin)} / ${money(-s.avgLoss)}`],
    ["Avg R", s.avgR !== null ? `${s.avgR.toFixed(2)}R` : "—"],
    ["Best / worst", `${money(s.best, true)} / ${money(s.worst, true)}`],
    ["Max drawdown", money(-s.maxDrawdown)],
    ["Streaks", `${s.maxWinStreak} wins · ${s.maxLossStreak} losses`],
    ["Avg hold", duration(s.avgHold)],
    ["Fees paid", money(s.fees)],
  ];
  return (
    <div className="flex gap-4 p-3 text-xs">
      <div className="grid flex-1 grid-cols-3 gap-2 xl:grid-cols-4">
        {cards.map(([label, value, color]) => (
          <div key={label} className="rounded-xl bg-[var(--bg)] px-2 py-1.5">
            <div className="text-[var(--muted)]">{label}</div>
            <div className="font-semibold tabular-nums" style={{ color }}>
              {value}
            </div>
          </div>
        ))}
      </div>
      <div className="flex w-80 shrink-0 flex-col gap-3">
        <div>
          <div className="mb-1 text-[var(--muted)]">Equity curve (closed trades)</div>
          <EquityCurve points={s.curve} />
        </div>
        <div>
          <div className="mb-1 text-[var(--muted)]">By weekday</div>
          <Bars values={s.byWeekday} labels={["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]} />
        </div>
      </div>
    </div>
  );
}

function EquityCurve({ points }: { points: number[] }) {
  const w = 320;
  const h = 90;
  if (points.length < 2) return <div className="h-[90px] rounded-lg bg-[var(--bg)]" />;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const d = points.map((v, i) => `${i ? "L" : "M"}${(i / (points.length - 1)) * w},${h - ((v - min) / span) * (h - 8) - 4}`).join(" ");
  const up = points.at(-1)! >= points[0];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-[90px] w-full rounded-lg bg-[var(--bg)]">
      <path d={d} fill="none" stroke={up ? "#30d158" : "#ff453a"} strokeWidth={1.6} />
    </svg>
  );
}

function Bars({ values, labels }: { values: number[]; labels: string[] }) {
  const max = Math.max(1, ...values.map(Math.abs));
  return (
    <div className="flex h-16 items-center gap-1 rounded-lg bg-[var(--bg)] px-2">
      {values.map((v, i) => (
        <div key={i} className="flex h-full flex-1 flex-col items-center justify-center" title={`${labels[i]}: ${money(v, true)}`}>
          <div className="flex h-6 w-full items-end justify-center">
            {v > 0 && <div className="w-3 rounded-t bg-[#30d158]" style={{ height: `${(v / max) * 100}%` }} />}
          </div>
          <div className="flex h-6 w-full items-start justify-center">
            {v < 0 && <div className="w-3 rounded-b bg-[#ff453a]" style={{ height: `${(-v / max) * 100}%` }} />}
          </div>
          <span className="text-[9px] text-[var(--muted)]">{labels[i]}</span>
        </div>
      ))}
    </div>
  );
}

function Table({ head, rows, empty }: { head: string[]; rows: React.ReactNode[][]; empty: string }) {
  if (!rows.length) return <div className="px-3 py-3 text-xs text-[var(--muted)]">{empty}</div>;
  return (
    <table className="w-full text-xs tabular-nums">
      <thead className="sticky top-0 bg-[var(--panel)] text-left text-[var(--muted)]">
        <tr>
          {head.map((h, i) => (
            <th key={i} className="whitespace-nowrap px-3 py-1.5 font-normal">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-[var(--border)]">
        {rows.map((r, i) => (
          <tr key={i} className="hover:bg-[var(--hover)]">
            {r.map((c, j) => (
              <td key={j} className="whitespace-nowrap px-3 py-1.5">
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SideTag({ side }: { side: "buy" | "sell" }) {
  return (
    <span className={`font-semibold ${side === "buy" ? "text-[#5b8cff]" : "text-[#ff6b6b]"}`}>{side === "buy" ? "Long" : "Short"}</span>
  );
}

function SymbolLink({ symbol, onClick }: { symbol: string; onClick: (s: string) => void }) {
  return (
    <button onClick={() => onClick(symbol)} className="font-medium hover:text-[var(--accent)]">
      {symbol}
    </button>
  );
}

function SmallButton({
  onClick,
  children,
  danger,
  title,
}: {
  onClick: () => void;
  children: React.ReactNode;
  danger?: boolean;
  title?: string;
}) {
  return (
    <button
      title={title}
      onClick={onClick}
      className={`rounded-lg border border-[var(--border)] px-1.5 py-0.5 text-[11px] hover:bg-[var(--hover)] ${danger ? "hover:text-[#ff6961]" : ""}`}
    >
      {children}
    </button>
  );
}
