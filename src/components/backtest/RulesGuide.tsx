"use client";

import { useState } from "react";
import { ACCOUNT_SIZES, PLANS, defaultAccountConfig, resolveRules, type AccountConfig, type Rules } from "@/lib/backtest/accounts";
import { money } from "@/lib/format";

const pct = (f: number) => `${Math.round(f * 100)}%`;

/** The main screen's "Prop firm rules" page: every rule the simulator enforces, in plain words. */
export function RulesGuide() {
  const [cfg, setCfg] = useState<AccountConfig>(() => ({ ...defaultAccountConfig(), plan: "flex" }));
  const plans = PLANS.filter((p) => p.id !== "custom");
  const r = resolveRules(cfg);
  const funded = cfg.plan === "direct" || cfg.stage === "funded";
  const set = (patch: Partial<AccountConfig>) => setCfg((c) => ({ ...c, ...patch }));

  return (
    <div className="space-y-6">
      <div className="card flex flex-wrap items-center gap-3 p-3">
        <Segment
          value={cfg.plan}
          options={plans.map((p) => [p.id, p.name] as const)}
          onChange={(plan) => set({ plan, stage: plan === "direct" ? "funded" : cfg.stage })}
        />
        <Segment value={String(cfg.size)} options={ACCOUNT_SIZES.map((s) => [String(s), `${s}K`] as const)} onChange={(s) => set({ size: Number(s) as AccountConfig["size"] })} />
        {cfg.plan !== "direct" && (
          <Segment
            value={cfg.stage}
            options={[
              ["evaluation", "Evaluation"],
              ["funded", "Funded"],
            ]}
            onChange={(stage) => set({ stage })}
          />
        )}
        {cfg.plan === "daily" && (
          <Segment
            value={cfg.drawdown}
            options={[
              ["eod", "End-of-day drawdown"],
              ["intraday", "Intraday drawdown"],
            ]}
            onChange={(drawdown) => set({ drawdown })}
          />
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Big label="Account" value={money(r.startBalance)} sub={r.title} />
        <Big
          label={funded ? "Drawdown stops trailing at" : "Profit target"}
          value={funded ? money(r.trailUntil ?? r.startBalance) : money(r.startBalance + (r.profitTarget ?? 0))}
          sub={funded ? "Then the floor locks at start + $100" : `+${money(r.profitTarget ?? 0)} to pass`}
        />
        <Big label="Max loss" value={money(r.maxLoss)} sub={`Fail below ${money(r.startBalance - r.maxLoss)} to start`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Max loss limit" tone="red">
          <Explain rules={r} />
        </Card>
        <Card title="Daily loss limit" tone="amber">
          {r.dailyLoss === null ? (
            <p>None on this account. Only the max loss limit can end it.</p>
          ) : (
            <>
              <p>
                Lose <b>{money(r.dailyLoss)}</b> in one trading day and your trades are closed and the account is locked until the next session
                opens at <b>6:00 PM New York time</b>.
              </p>
              <p>It’s a soft breach: the account isn’t failed, you just stop for the day.</p>
              {r.scaleDll && <p>Once the balance passes {money(r.trailUntil!)}, the limit becomes 60% of your best end-of-day profit.</p>}
            </>
          )}
        </Card>
        <Card title={funded ? "Payouts" : "Passing"} tone="green">
          {!funded ? (
            <>
              <p>
                Reach <b>{money(r.startBalance + (r.profitTarget ?? 0))}</b> (a profit of {money(r.profitTarget ?? 0)}) without touching the max loss
                limit.
              </p>
              {r.consistencyToPass !== null ? (
                <p>
                  Consistency: your best day can be at most <b>{pct(r.consistencyToPass)}</b> of your total profit. Going over doesn’t fail you,
                  keep trading until the best day is a smaller share.
                </p>
              ) : (
                <p>No consistency rule to pass.</p>
              )}
            </>
          ) : r.payout ? (
            <ul className="space-y-1.5">
              {r.payout.profitableDays && (
                <li>
                  {r.payout.profitableDays} profitable days of at least {money(r.payout.minDayProfit ?? 0)} per payout.
                </li>
              )}
              {r.payout.minCycleProfit && <li>At least {money(r.payout.minCycleProfit)} profit since the last payout.</li>}
              {r.payout.buffer && <li>The balance must stay above {money(r.payout.buffer)} after the payout.</li>}
              {r.consistencyForPayout !== null && <li>Best day at most {pct(r.consistencyForPayout)} of the cycle’s profit.</li>}
              <li>
                {money(r.payout.minAmount)} minimum
                {r.payout.maxAmount !== null ? `, up to ${money(r.payout.maxAmount)}` : ""}
                {r.payout.maxShareOfProfit ? ` or ${pct(r.payout.maxShareOfProfit)} of the profit, whichever is less` : ""}.
              </li>
              <li>You keep {pct(r.payout.split)} of every payout.</li>
            </ul>
          ) : (
            <p>No payouts on this account.</p>
          )}
        </Card>
        <Card title="Size" tone="blue">
          <p>
            Up to <b>{r.maxMinis} minis</b> or <b>{r.maxMinis * 10} micros</b> open at once (10 micros count as 1 mini).
          </p>
          {r.scaling && (
            <p>
              Scaling plan while funded:{" "}
              {r.scaling.map(([from, minis], i) => (
                <span key={from}>
                  {i ? " · " : ""}
                  {money(from)}+ → {minis}
                </span>
              ))}{" "}
              minis.
            </p>
          )}
          <p>Orders are sized in micros (MNQ, MES, MYM, MGC, MCL) so the loss at your stop is as close as possible to what you chose to risk.</p>
        </Card>
      </div>

      <Card title="Every session" tone="grey">
        <ul className="grid gap-x-8 gap-y-1.5 md:grid-cols-2">
          <li>All times are New York time. A trading day runs 6:00 PM to 5:00 PM.</li>
          <li>Open trades are closed at 4:45 PM and pending orders cancelled. Trading reopens at 6:00 PM.</li>
          <li>Market orders fill at the last price. Limit, stop, stop-loss and take-profit fill on the bar that reaches them; a gap fills at the open.</li>
          <li>If one bar hits both your stop and your target, the stop counts.</li>
          <li>Commission: $1.75 per side on minis, $0.50 per side on micros.</li>
          {r.notes
            .filter((n) => !n.startsWith("Flat by"))
            .map((n) => (
              <li key={n}>{n}</li>
            ))}
        </ul>
      </Card>

      <Card title="How to trade" tone="grey">
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>Pick the Long or Short position tool on the left and click the chart.</li>
          <li>Drag its entry, target and stop where you want them.</li>
          <li>Right-click it, type how much to risk ($ or % of the balance), and press Buy or Sell.</li>
          <li>Drag the stop and target lines on the chart to move them; ✕ closes the trade.</li>
        </ol>
      </Card>

      <p className="text-xs text-[var(--muted)]">
        These presets follow Lucid Trading’s published rules (December 2026). TradingOS isn’t affiliated with Lucid; it’s for practice only.
      </p>
    </div>
  );
}

function Explain({ rules: r }: { rules: Rules }) {
  const trail = r.drawdown === "intraday" ? "your highest balance, including open profit" : "your highest end-of-day balance";
  return (
    <>
      <p>
        Your floor starts at <b>{money(r.startBalance - r.maxLoss)}</b>. If your balance, including open trades, touches it, the account fails.
      </p>
      <p>
        The floor follows {trail}, staying {money(r.maxLoss)} below it, until it reaches <b>{money(r.lockedFloor ?? r.startBalance + 100)}</b>.
        From then on it doesn’t move.
      </p>
      {r.drawdown === "eod" && <p>Because it trails end-of-day, a winning trade you give back during the day doesn’t raise the floor.</p>}
    </>
  );
}

function Segment<T extends string>({ value, options, onChange }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-xl bg-[var(--bg)] p-1">
      {options.map(([v, label]) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-all ${
            value === v ? "bg-[var(--panel-2)] text-[var(--text)] shadow-[0_1px_4px_rgba(0,0,0,0.35)]" : "text-[var(--muted)] hover:text-[var(--text)]"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Big({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="card p-5">
      <div className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{label}</div>
      <div className="mt-1 text-3xl font-bold tabular-nums tracking-tight">{value}</div>
      <div className="mt-1 text-sm text-[var(--muted)]">{sub}</div>
    </div>
  );
}

const TONES = { red: "#ff453a", amber: "#ffd60a", green: "#30d158", blue: "#64d2ff", grey: "#8e8e93" };

function Card({ title, tone, children }: { title: string; tone: keyof typeof TONES; children: React.ReactNode }) {
  return (
    <section className="card p-5 text-sm leading-relaxed">
      <h3 className="mb-2 flex items-center gap-2 font-bold">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: TONES[tone], boxShadow: `0 0 10px ${TONES[tone]}` }} />
        {title}
      </h3>
      <div className="space-y-2 text-[color-mix(in_srgb,var(--text)_80%,transparent)]">{children}</div>
    </section>
  );
}
