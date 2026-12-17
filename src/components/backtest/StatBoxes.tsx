"use client";

import type { Rules } from "@/lib/backtest/accounts";
import { dailyLimit, dayPnl, equity, lossFloor, openPnl, type Ledger } from "@/lib/backtest/engine";
import { money } from "@/lib/format";

const GREEN = "#30d158";
const RED = "#ff453a";
const AMBER = "#ffd60a";
const BLUE = "#64d2ff";

/** Balance, P&L and daily loss limit in small boxes, each with a glowing bar showing where the account stands. */
export function StatBoxes({ ledger: l, rules: r, onClick }: { ledger: Ledger; rules: Rules; onClick: () => void }) {
  const eq = equity(l);
  const open = l.open.reduce((s, t) => s + openPnl(t, l.lastPrice[t.symbol] ?? t.entry) - t.commission, 0);
  const profit = eq - r.startBalance;
  const floor = lossFloor(l, r);

  // Balance: from the start to the profit target (funded: up to where the drawdown stops trailing).
  const goal = r.profitTarget ?? (r.trailUntil !== null ? r.trailUntil - r.startBalance : null);
  const toGoal = goal ? (l.balance - r.startBalance) / goal : 1;

  // P&L: how much room is left before the max loss floor.
  const room = floor === null ? 1 : (eq - floor) / r.maxLoss;

  // Daily loss limit: what's left of today's allowance.
  const dll = dailyLimit(l, r);
  const today = dayPnl(l);
  const dllLeft = dll === null ? null : Math.max(0, dll + Math.min(0, today));

  return (
    <button onClick={onClick} title="Account & rules" className="flex items-stretch gap-1.5">
      <Box
        label="Balance"
        value={money(l.balance)}
        fill={toGoal}
        color={GREEN}
        hint={
          r.profitTarget !== null
            ? `${money(Math.max(0, l.balance - r.startBalance))} of the ${money(r.profitTarget)} profit target`
            : goal
              ? `${money(Math.max(0, l.balance - r.startBalance))} of ${money(goal)} until the drawdown stops trailing`
              : "No target on this account"
        }
      />
      <Box
        label={l.open.length ? "P&L · open" : "P&L"}
        value={money(l.open.length ? open : profit, true)}
        valueColor={(l.open.length ? open : profit) >= 0 ? GREEN : RED}
        fill={room}
        color={room > 0.5 ? BLUE : room > 0.25 ? AMBER : RED}
        hint={floor === null ? "No max loss on this account" : `${money(Math.max(0, eq - floor))} left before the max loss (${money(floor)})`}
      />
      {dll !== null && dllLeft !== null && (
        <Box
          label="Daily loss"
          value={`${money(dllLeft)} left`}
          fill={dllLeft / dll}
          color={dllLeft / dll > 0.5 ? BLUE : dllLeft / dll > 0.25 ? AMBER : RED}
          hint={`Today ${money(today, true)} of a ${money(dll)} daily loss limit`}
        />
      )}
      {l.status !== "active" && (
        <span
          className={`flex items-center rounded-xl px-2.5 text-[11px] font-bold ${
            l.status === "passed" ? "bg-[#30d15822] text-[#30d158]" : "bg-[#ff453a22] text-[#ff453a]"
          }`}
        >
          {l.status === "passed" ? "PASSED" : "FAILED"}
        </span>
      )}
    </button>
  );
}

function Box({
  label,
  value,
  valueColor,
  fill,
  color,
  hint,
}: {
  label: string;
  value: string;
  valueColor?: string;
  fill: number;
  color: string;
  hint: string;
}) {
  const pct = Math.max(0, Math.min(1, fill)) * 100;
  return (
    <span
      title={hint}
      className="flex w-[118px] flex-col justify-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-left transition-colors hover:border-[color-mix(in_srgb,var(--text)_25%,transparent)]"
    >
      <span className="flex items-baseline justify-between gap-1">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">{label}</span>
      </span>
      <span className="truncate text-[13px] font-bold leading-none tabular-nums" style={{ color: valueColor }}>
        {value}
      </span>
      <span className="saber-track">
        <span className="saber" style={{ width: `${pct}%`, ["--saber" as string]: color }} />
      </span>
    </span>
  );
}
