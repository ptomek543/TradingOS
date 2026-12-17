"use client";

import { useState } from "react";
import { allowedMinis, type Rules } from "@/lib/backtest/accounts";
import {
  consistencyRatio,
  dailyLimit,
  dayPnl,
  equity,
  lossFloor,
  openMinis,
  payoutStatus,
  type Ledger,
} from "@/lib/backtest/engine";
import { money } from "@/lib/format";

type Props = {
  rules: Rules;
  ledger: Ledger;
  onPayout: (amount: number) => string | null;
  onRestart: () => void;
};

/** Account objectives and limits, with progress, like a prop firm's dashboard. */
export function AccountPanel({ rules: r, ledger: l, onPayout, onRestart }: Props) {
  const eq = equity(l);
  const profit = l.balance - r.startBalance;
  const floor = lossFloor(l, r);
  const dll = dailyLimit(l, r);
  const today = dayPnl(l);
  const ratio = consistencyRatio(l);
  const cycleRatio = consistencyRatio(l, true);
  const minis = allowedMinis(r, profit);
  const days = Object.keys(l.days).length;

  return (
    <div className="flex flex-col gap-3 p-3 text-sm">
      <div>
        <div className="font-semibold">{r.title}</div>
        <div className="text-xs text-[var(--muted)]">Practice account modeled on Lucid Trading&apos;s published rules.</div>
      </div>

      {l.status !== "active" && (
        <div
          className={`rounded-md px-3 py-2 text-sm ${
            l.status === "passed" ? "bg-[#08998122] text-[#3ddc97]" : "bg-[#f2364522] text-[#ff8a8a]"
          }`}
        >
          <div className="font-semibold">{l.status === "passed" ? "Passed 🎉" : "Account failed"}</div>
          <div className="text-xs">{l.statusText}</div>
          <button onClick={onRestart} className="mt-2 rounded bg-[var(--hover)] px-2 py-1 text-xs text-[var(--text)]">
            Retry from the start
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Tile label="Balance" value={money(l.balance)} />
        <Tile label="Equity" value={money(eq)} />
        <Tile label="Profit" value={money(profit, true)} color={profit >= 0 ? "#3ddc97" : "#ff8a8a"} />
        <Tile label="Today" value={money(today, true)} color={today >= 0 ? "#3ddc97" : "#ff8a8a"} />
      </div>

      {r.profitTarget !== null && (
        <Meter
          label="Profit target"
          value={Math.max(0, profit)}
          max={r.profitTarget}
          text={`${money(Math.max(0, profit))} / ${money(r.profitTarget)}`}
          color="#089981"
        />
      )}

      {floor !== null && (
        <Meter
          label={`Max loss (${r.drawdown === "intraday" ? "intraday trailing" : "end-of-day trailing"}${l.floorLocked ? ", locked" : ""})`}
          value={Math.max(0, eq - floor)}
          max={r.maxLoss}
          text={`${money(Math.max(0, eq - floor))} left · floor ${money(floor)}`}
          color={eq - floor < r.maxLoss * 0.25 ? "#f23645" : "#f7a600"}
          hint={
            r.trailUntil !== null && !l.floorLocked
              ? `Trails your best ${r.drawdown === "intraday" ? "equity" : "end-of-day balance"}; locks at ${money(r.lockedFloor!)} once the balance reaches ${money(r.trailUntil)}.`
              : undefined
          }
        />
      )}

      {dll !== null && (
        <Meter
          label="Daily loss limit (soft)"
          value={Math.max(0, dll + Math.min(0, today))}
          max={dll}
          text={`${money(Math.max(0, dll + Math.min(0, today)))} left of ${money(dll)}`}
          color="#f7a600"
          hint="Hitting it closes your trades and locks trading until 6 PM ET. The account stays alive."
        />
      )}

      {r.consistencyToPass !== null && (
        <Meter
          label={`Consistency (best day ≤ ${Math.round(r.consistencyToPass * 100)}% of profit)`}
          value={ratio === null ? 0 : ratio * 100}
          max={100}
          text={ratio === null ? "No profit yet" : `Best day = ${Math.round(ratio * 100)}% of profit`}
          color={ratio !== null && ratio > r.consistencyToPass ? "#f23645" : "#089981"}
          hint="Needed to pass. Going over doesn't fail you: keep trading until the best day is a smaller share."
        />
      )}

      <div className="rounded-md border border-[var(--border)] p-2 text-xs">
        <Line label="Contracts open" value={isFinite(minis) ? `${fmtMinis(openMinis(l))} / ${minis} minis (or ${minis * 10} micros)` : fmtMinis(openMinis(l))} />
        {r.scaling && <Line label="Scaling plan" value={r.scaling.map(([p, m]) => `${money(p)}+: ${m}`).join(" · ")} />}
        <Line label="Trading days" value={String(days)} />
        {r.flatAt1645 && <Line label="Flat by" value="4:45 PM ET (auto-closed)" />}
        {l.lockedUntil > 0 && <Line label="Daily lock" value="see log" />}
      </div>

      {r.payout && <Payout rules={r} ledger={l} cycleRatio={cycleRatio} onPayout={onPayout} />}

      {r.notes.length > 0 && (
        <ul className="list-disc space-y-1 pl-4 text-[11px] text-[var(--muted)]">
          {r.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

const fmtMinis = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function Payout({
  rules: r,
  ledger: l,
  cycleRatio,
  onPayout,
}: {
  rules: Rules;
  ledger: Ledger;
  cycleRatio: number | null;
  onPayout: (amount: number) => string | null;
}) {
  const s = payoutStatus(l, r);
  const [amount, setAmount] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="rounded-md border border-[var(--border)] p-2 text-xs">
      <div className="mb-1 font-medium">Payouts ({Math.round((r.payout?.split ?? 0.9) * 100)}% to you)</div>
      {r.consistencyForPayout !== null && (
        <Line
          label={`Consistency (≤ ${Math.round(r.consistencyForPayout * 100)}%)`}
          value={cycleRatio === null ? "—" : `${Math.round(cycleRatio * 100)}%`}
        />
      )}
      <Line label="Taken so far" value={`${l.payouts.length} · ${money(l.payouts.reduce((s, p) => s + p.amount, 0))}`} />
      {s.ok ? (
        <div className="mt-2 flex gap-1">
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder={`up to ${money(s.max)}`}
            className="h-7 flex-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 outline-none"
          />
          <button
            onClick={() => {
              setMsg(onPayout(Number(amount)));
              setAmount("");
            }}
            className="rounded bg-[var(--accent)] px-2 text-white"
          >
            Request
          </button>
        </div>
      ) : (
        <ul className="mt-1 list-disc pl-4 text-[var(--muted)]">
          {s.reasons.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      {msg && <div className="mt-1 text-[#ff8a8a]">{msg}</div>}
    </div>
  );
}

function Tile({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="rounded-md bg-[var(--bg)] px-2 py-1.5">
      <div className="text-[11px] text-[var(--muted)]">{label}</div>
      <div className="font-semibold tabular-nums" style={{ color }}>
        {value}
      </div>
    </div>
  );
}

function Meter({
  label,
  value,
  max,
  text,
  color,
  hint,
}: {
  label: string;
  value: number;
  max: number;
  text: string;
  color: string;
  hint?: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div title={hint}>
      <div className="mb-1 flex justify-between text-xs">
        <span className="text-[var(--muted)]">{label}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[var(--bg)]">
        <div className="h-full rounded-full transition-[width]" style={{ width: `${pct}%`, background: color }} />
      </div>
      <div className="mt-1 text-xs tabular-nums">{text}</div>
      {hint && <div className="text-[11px] text-[var(--muted)]">{hint}</div>}
    </div>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2 py-0.5">
      <span className="text-[var(--muted)]">{label}</span>
      <span className="text-right tabular-nums">{value}</span>
    </div>
  );
}
