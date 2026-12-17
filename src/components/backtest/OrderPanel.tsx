"use client";

import type { TicketPreview, Ticket } from "@/lib/backtest/ticket";
import { formatPrice, money, qtyText } from "@/lib/format";
import { instrument } from "@/lib/market/instruments";

type Props = {
  symbol: string;
  ticket: Ticket;
  onChange: (t: Ticket) => void;
  preview: TicketPreview;
  onSubmit: () => void;
  /** Minis allowed / open, for prop accounts. */
  sizeNote: string | null;
};

const field =
  "h-8 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-sm tabular-nums outline-none focus:border-[var(--accent)]";

/** The order ticket: side, type, size by risk, stop, target and break-even. */
export function OrderPanel({ symbol, ticket: t, onChange, preview: p, onSubmit, sizeNote }: Props) {
  const set = (patch: Partial<Ticket>) => onChange({ ...t, ...patch });
  const inst = instrument(symbol);
  const futures = inst.qtyStep >= 1;
  const unit = futures ? "contracts" : "coins";

  return (
    <div className="flex flex-col gap-3 p-3 text-sm">
      <div className="flex items-baseline justify-between">
        <span className="font-semibold">{symbol}</span>
        <span className="text-xs text-[var(--muted)]">
          {inst.name} · tick {inst.tick} = ${(inst.tick * inst.pointValue).toFixed(2)}
        </span>
      </div>

      {/* Side */}
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--bg)] p-1">
        {(["sell", "buy"] as const).map((side) => (
          <button
            key={side}
            onClick={() => set({ side })}
            className={`h-8 rounded-lg font-semibold transition-colors ${
              t.side === side
                ? side === "buy"
                  ? "bg-[#2962ff] text-white"
                  : "bg-[#ff453a] text-white"
                : "text-[var(--muted)] hover:text-[var(--text)]"
            }`}
          >
            {side === "buy" ? "Buy" : "Sell"}
          </button>
        ))}
      </div>

      {/* Order type */}
      <div className="grid grid-cols-3 gap-1">
        {(["market", "limit", "stop"] as const).map((type) => (
          <button
            key={type}
            onClick={() => set({ type, price: type !== "market" && !t.price ? String(p.entry || "") : t.price })}
            className={`h-7 rounded-lg border text-xs capitalize ${
              t.type === type ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)] text-[var(--muted)]"
            }`}
          >
            {type}
          </button>
        ))}
      </div>
      {t.type !== "market" && (
        <Row label={`${t.type === "limit" ? "Limit" : "Stop"} price`}>
          <input className={field} value={t.price} onChange={(e) => set({ price: e.target.value })} inputMode="decimal" />
        </Row>
      )}

      {/* Size */}
      <div className="rounded-xl border border-[var(--border)] p-2">
        <div className="mb-2 flex gap-1 text-xs">
          {(
            [
              ["riskPct", "Risk %"],
              ["riskUsd", "Risk $"],
              ["contracts", futures ? "Contracts" : "Units"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              onClick={() => set({ sizing: v })}
              className={`flex-1 rounded-lg py-1 ${t.sizing === v ? "bg-[var(--hover)] text-[var(--text)]" : "text-[var(--muted)]"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {t.sizing === "riskPct" && (
          <>
            <div className="mb-1.5 flex gap-1">
              {["0.25", "0.5", "1", "2"].map((v) => (
                <button
                  key={v}
                  onClick={() => set({ riskPct: v })}
                  className={`flex-1 rounded-lg border py-0.5 text-xs ${
                    t.riskPct === v ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)] text-[var(--muted)]"
                  }`}
                >
                  {v}%
                </button>
              ))}
            </div>
            <input className={field} value={t.riskPct} onChange={(e) => set({ riskPct: e.target.value })} inputMode="decimal" />
          </>
        )}
        {t.sizing === "riskUsd" && (
          <input className={field} value={t.riskUsd} onChange={(e) => set({ riskUsd: e.target.value })} inputMode="decimal" />
        )}
        {t.sizing === "contracts" && (
          <div className="flex gap-1">
            <button className="h-8 w-8 rounded-lg border border-[var(--border)]" onClick={() => set({ qty: String(Math.max(inst.qtyStep, (Number(t.qty) || 0) - inst.qtyStep)) })}>
              −
            </button>
            <input className={field} value={t.qty} onChange={(e) => set({ qty: e.target.value })} inputMode="decimal" />
            <button className="h-8 w-8 rounded-lg border border-[var(--border)]" onClick={() => set({ qty: String((Number(t.qty) || 0) + inst.qtyStep) })}>
              +
            </button>
          </div>
        )}
        <div className="mt-1.5 flex justify-between text-xs text-[var(--muted)]">
          <span>
            Size: <b className="text-[var(--text)]">{p.qty ? qtyText(p.qty) : "—"}</b> {unit}
          </span>
          {sizeNote && <span>{sizeNote}</span>}
        </div>
      </div>

      {/* Exits */}
      <ExitRow
        label="Stop loss"
        on={t.slOn}
        onToggle={(slOn) => set({ slOn })}
        value={t.sl}
        onValue={(sl) => set({ sl })}
        unit={t.slUnit}
        units={[
          ["ticks", "Ticks"],
          ["points", "Points"],
          ["price", "Price"],
          ["usd", "$"],
        ]}
        onUnit={(slUnit) => set({ slUnit: slUnit as Ticket["slUnit"] })}
        hint={p.sl !== undefined ? `@ ${formatPrice(p.sl, symbol)}` : undefined}
        color="#ff453a"
      />
      <ExitRow
        label="Take profit"
        on={t.tpOn}
        onToggle={(tpOn) => set({ tpOn })}
        value={t.tp}
        onValue={(tp) => set({ tp })}
        unit={t.tpUnit}
        units={[
          ["rr", "R"],
          ["ticks", "Ticks"],
          ["points", "Points"],
          ["price", "Price"],
          ["usd", "$"],
        ]}
        onUnit={(tpUnit) => set({ tpUnit: tpUnit as Ticket["tpUnit"] })}
        hint={p.tp !== undefined ? `@ ${formatPrice(p.tp, symbol)}` : undefined}
        color="#30d158"
      />
      <ExitRow
        label="Auto break-even"
        on={t.beOn}
        onToggle={(beOn) => set({ beOn })}
        value={t.be}
        onValue={(be) => set({ be })}
        unit={t.beUnit}
        units={[
          ["rr", "R"],
          ["ticks", "Ticks"],
        ]}
        onUnit={(beUnit) => set({ beUnit: beUnit as Ticket["beUnit"] })}
        hint="profit moves the stop to entry"
        color="var(--accent)"
      />

      {/* Summary */}
      <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--bg)] p-2 text-center text-xs">
        <Stat label="Risk" value={p.loss !== undefined ? money(-p.loss) : "—"} color="#ff453a" />
        <Stat label="Reward" value={p.profit !== undefined ? money(p.profit) : "—"} color="#30d158" />
        <Stat label="R:R" value={p.rr !== undefined ? `1 : ${p.rr.toFixed(2)}` : "—"} />
      </div>
      <div className="-mt-1 text-[11px] text-[var(--muted)]">Includes {money(p.commission)} commission (round trip).</div>

      {p.problem && <div className="rounded-lg bg-[#ff453a22] px-2 py-1.5 text-xs text-[#ff6961]">{p.problem}</div>}

      <button
        disabled={!!p.problem}
        onClick={onSubmit}
        className={`h-10 rounded-xl font-semibold text-white disabled:opacity-40 ${t.side === "buy" ? "bg-[#2962ff]" : "bg-[#ff453a]"} hover:brightness-110`}
      >
        {t.side === "buy" ? "Buy" : "Sell"} {p.qty ? qtyText(p.qty) : ""} {symbol}{" "}
        {t.type === "market" ? "at market" : `${t.type} @ ${t.price}`}
      </button>
      <p className="text-[11px] leading-relaxed text-[var(--muted)]">
        Tip: right-click the chart for limit and stop orders at that price, drag stop and target lines to move them,
        or draw a Long/Short position and press “Place order”.
      </p>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-[var(--muted)]">{label}</span>
      {children}
    </label>
  );
}

function ExitRow({
  label,
  on,
  onToggle,
  value,
  onValue,
  unit,
  units,
  onUnit,
  hint,
  color,
}: {
  label: string;
  on: boolean;
  onToggle: (v: boolean) => void;
  value: string;
  onValue: (v: string) => void;
  unit: string;
  units: (readonly [string, string])[];
  onUnit: (u: string) => void;
  hint?: string;
  color: string;
}) {
  return (
    <div className={`rounded-xl border border-[var(--border)] p-2 ${on ? "" : "opacity-60"}`}>
      <label className="mb-1.5 flex cursor-pointer items-center gap-2 text-xs">
        <input type="checkbox" checked={on} onChange={(e) => onToggle(e.target.checked)} style={{ accentColor: color }} />
        <span className="font-medium" style={{ color: on ? color : undefined }}>
          {label}
        </span>
        {on && hint && <span className="ml-auto text-[var(--muted)]">{hint}</span>}
      </label>
      {on && (
        <div className="flex gap-1">
          <input className={field} value={value} onChange={(e) => onValue(e.target.value)} inputMode="decimal" />
          <select
            value={unit}
            onChange={(e) => onUnit(e.target.value)}
            className="h-8 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-1 text-xs outline-none"
          >
            {units.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div>
      <div className="text-[var(--muted)]">{label}</div>
      <div className="font-semibold tabular-nums" style={{ color }}>
        {value}
      </div>
    </div>
  );
}
