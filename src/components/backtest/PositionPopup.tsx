"use client";

import { useEffect, useRef } from "react";
import type { OrderRequest, Side } from "@/lib/backtest/engine";
import type { Drawing } from "@/lib/drawings";
import { formatPrice, money } from "@/lib/format";
import { commissionFor, instrument, microOf, roundToTick } from "@/lib/market/instruments";

export type RiskSetting = { mode: "usd" | "pct"; value: number; entry: "market" | "price" };
export const defaultRisk = (): RiskSetting => ({ mode: "usd", value: 250, entry: "market" });

type Props = {
  drawing: Drawing;
  /** The chart's symbol. */
  symbol: string;
  market: number | undefined;
  balance: number;
  risk: RiskSetting;
  onRisk: (r: RiskSetting) => void;
  x: number;
  y: number;
  onPlace: (req: OrderRequest) => void;
  onClose: () => void;
};

export type PositionPlan = {
  side: Side;
  entry: number;
  stop: number;
  target: number;
  /** What gets traded: the micro of an index/metal/energy future when there is one. */
  tradeSymbol: string;
  qty: number;
  riskUsd: number;
  rewardUsd: number;
  rr: number;
  problem: string | null;
  request: OrderRequest | null;
};

/** Size a position from a long/short drawing so the loss at the stop is as close as possible to the risk. */
export function planPosition(d: Drawing, symbol: string, market: number | undefined, balance: number, risk: RiskSetting): PositionPlan {
  const inst = instrument(symbol);
  const side: Side = d.tool === "long" ? "buy" : "sell";
  const s = side === "buy" ? 1 : -1;
  const drawn = roundToTick(inst, d.points[0].price);
  const target = roundToTick(inst, d.points[1].price);
  const stop = roundToTick(inst, d.points[2].price);
  const entry = risk.entry === "market" && market !== undefined ? market : drawn;
  const tradeSymbol = microOf(symbol) ?? symbol;
  const t = instrument(tradeSymbol);
  const empty = (problem: string): PositionPlan => ({
    side, entry, stop, target, tradeSymbol, qty: 0, riskUsd: 0, rewardUsd: 0, rr: 0, problem, request: null,
  });

  if (market === undefined) return empty("No price yet: press play or step forward first.");
  if ((entry - stop) * s <= 0) return empty(`The stop is on the wrong side of the ${risk.entry === "market" ? "price" : "entry"}.`);
  if ((target - entry) * s <= 0) return empty(`The target is on the wrong side of the ${risk.entry === "market" ? "price" : "entry"}.`);
  const want = risk.mode === "usd" ? risk.value : (balance * risk.value) / 100;
  if (!(want > 0)) return empty("Enter how much to risk.");

  // Loss per contract at the stop, commission included.
  const perContract = Math.abs(entry - stop) * t.pointValue + 2 * commissionFor(t, 1, entry);
  let qty: number;
  if (t.qtyStep >= 1) qty = Math.max(1, Math.round(want / perContract));
  else qty = Math.max(t.qtyStep, Math.round(want / perContract / t.qtyStep) * t.qtyStep);
  qty = Math.round(qty * 1000) / 1000;

  const fees = 2 * commissionFor(t, qty, entry);
  const riskUsd = Math.abs(entry - stop) * t.pointValue * qty + fees;
  const rewardUsd = Math.abs(target - entry) * t.pointValue * qty - fees;
  const pending = risk.entry === "price" && Math.abs(drawn - market) >= inst.tick / 2;
  const type = !pending ? "market" : (side === "buy") === drawn < market ? "limit" : "stop";
  return {
    side,
    entry,
    stop,
    target,
    tradeSymbol,
    qty,
    riskUsd,
    rewardUsd,
    rr: Math.abs(target - entry) / Math.abs(entry - stop),
    problem: null,
    request: { symbol: tradeSymbol, side, type, qty, price: type === "market" ? undefined : drawn, sl: stop, tp: target },
  };
}

/** The pop-up a long/short drawing opens: how much to risk, then place it. */
export function PositionPopup(p: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const plan = planPosition(p.drawing, p.symbol, p.market, p.balance, p.risk);
  const long = plan.side === "buy";
  const set = (patch: Partial<RiskSetting>) => p.onRisk({ ...p.risk, ...patch });
  const { onClose } = p;

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const fmt = (n: number) => formatPrice(n, p.symbol);
  const unit = instrument(plan.tradeSymbol).qtyStep >= 1 ? plan.tradeSymbol.replace("1!", "") : "";
  const presets = p.risk.mode === "usd" ? [100, 250, 500, 1000] : [0.25, 0.5, 1, 2];

  return (
    <div
      ref={ref}
      className="pop-in fixed z-50 w-72 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-[0_20px_60px_rgba(0,0,0,0.55)]"
      style={{ left: Math.min(p.x, window.innerWidth - 300), top: Math.min(p.y, window.innerHeight - 360) }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="flex items-center justify-between">
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${long ? "bg-[#30d15822] text-[#30d158]" : "bg-[#ff453a22] text-[#ff453a]"}`}>
          {long ? "Long" : "Short"} {p.symbol.replace("1!", "")}
        </span>
        <span className="text-xs font-semibold text-[var(--muted)] tabular-nums">{plan.rr ? `${plan.rr.toFixed(2)}R` : ""}</span>
      </div>

      <div className="mt-3 flex items-center justify-between text-sm font-semibold">
        <span>Risk</span>
        <div className="flex rounded-lg bg-[var(--bg)] p-0.5 text-xs">
          {(["usd", "pct"] as const).map((m) => (
            <button
              key={m}
              onClick={() => set({ mode: m, value: m === "usd" ? 250 : 0.5 })}
              className={`rounded-xl px-2 py-0.5 ${p.risk.mode === m ? "bg-[var(--hover)] text-[var(--text)]" : "text-[var(--muted)]"}`}
            >
              {m === "usd" ? "$" : "%"}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 focus-within:border-[var(--text)]">
        <span className="text-[var(--muted)]">{p.risk.mode === "usd" ? "$" : "%"}</span>
        <input
          autoFocus
          inputMode="decimal"
          value={Number.isFinite(p.risk.value) ? String(p.risk.value) : ""}
          onChange={(e) => set({ value: Number(e.target.value) })}
          onKeyDown={(e) => e.key === "Enter" && plan.request && p.onPlace(plan.request)}
          className="h-10 w-full bg-transparent text-lg font-bold tabular-nums outline-none"
        />
      </div>
      <div className="mt-2 grid grid-cols-4 gap-1">
        {presets.map((v) => (
          <button
            key={v}
            onClick={() => set({ value: v })}
            className={`rounded-lg py-1 text-xs font-semibold ${p.risk.value === v ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]"}`}
          >
            {p.risk.mode === "usd" ? `$${v}` : `${v}%`}
          </button>
        ))}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-1 rounded-lg bg-[var(--bg)] p-0.5 text-xs">
        {(
          [
            ["market", "At market"],
            ["price", `At ${fmt(roundToTick(instrument(p.symbol), p.drawing.points[0].price))}`],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            onClick={() => set({ entry: v })}
            className={`rounded-xl py-1 ${p.risk.entry === v ? "bg-[var(--hover)] font-semibold text-[var(--text)]" : "text-[var(--muted)]"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-3 space-y-1 text-xs">
        <Row label="Size" value={plan.qty ? `${plan.qty} ${unit}`.trim() : "—"} strong />
        <Row label="Stop" value={fmt(plan.stop)} />
        <Row label="Target" value={fmt(plan.target)} />
        <Row label="If stopped" value={plan.qty ? money(-plan.riskUsd) : "—"} color="#ff453a" />
        <Row label="If target" value={plan.qty ? money(plan.rewardUsd, true) : "—"} color="#30d158" />
      </div>

      {plan.problem && <div className="mt-3 rounded-lg bg-[#ff453a1f] px-2.5 py-1.5 text-xs text-[#ff8a80]">{plan.problem}</div>}

      <button
        disabled={!plan.request}
        onClick={() => plan.request && p.onPlace(plan.request)}
        className={`mt-3 h-10 w-full rounded-xl text-sm font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-40 ${long ? "bg-[#30d158]" : "bg-[#ff453a]"}`}
      >
        {long ? "Buy" : "Sell"} {plan.qty ? `${plan.qty} ${unit}` : ""}
      </button>
    </div>
  );
}

function Row({ label, value, color, strong }: { label: string; value: string; color?: string; strong?: boolean }) {
  return (
    <div className="flex justify-between">
      <span className="text-[var(--muted)]">{label}</span>
      <span className={`tabular-nums ${strong ? "text-sm font-bold" : "font-semibold"}`} style={{ color }}>
        {value}
      </span>
    </div>
  );
}
