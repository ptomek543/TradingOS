"use client";

import { useState } from "react";
import { UserMenu } from "@/components/auth/UserMenu";
import { SyncStatus } from "@/components/workspace/SyncStatus";
import {
  ACCOUNT_SIZES,
  PLANS,
  defaultAccountConfig,
  planName,
  resolveRules,
  type AccountConfig,
} from "@/lib/backtest/accounts";
import { createSession, type Session } from "@/lib/backtest/session";
import { money } from "@/lib/format";
import { INSTRUMENT_GROUPS, INSTRUMENTS, instrument } from "@/lib/market/instruments";
import { isFutures } from "@/lib/market/futures";
import { intervalLabel, type Interval } from "@/lib/market/types";
import type { SyncStatus as SyncState } from "@/lib/sync";
import { formatDateTime } from "@/lib/time";
import { fromLocalInput, toLocalInput } from "./ReplayControls";
import { RulesGuide } from "./RulesGuide";

const NY = "America/New_York";
const DAY = 86400;

const PRESETS: { label: string; symbols: string[] }[] = [
  { label: "NQ · ES · YM", symbols: ["NQ1!", "ES1!", "YM1!"] },
  { label: "NQ", symbols: ["NQ1!"] },
  { label: "ES", symbols: ["ES1!"] },
  { label: "Gold · Oil", symbols: ["GC1!", "CL1!"] },
  { label: "NQ · ES · Gold · Oil", symbols: ["NQ1!", "ES1!", "GC1!", "CL1!"] },
  { label: "BTC · ETH", symbols: ["BTCUSDT", "ETHUSDT"] },
];

const TIMEFRAMES: Interval[] = ["1m", "2m", "3m", "5m", "15m", "30m", "1h", "4h", "1d"];

type Props = {
  sessions: Session[];
  onCreate: (s: Session) => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  syncStatus: SyncState;
};

/** The main screen: your backtests, and a new one. */
export function Dashboard({ sessions, onCreate, onOpen, onDelete, syncStatus }: Props) {
  const timeZone = NY;
  const [creating, setCreating] = useState(sessions.length === 0);
  const [tab, setTab] = useState<"sessions" | "rules">("sessions");
  const sorted = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt);

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--text)]">
      <header className="glass sticky top-0 z-20 flex h-16 shrink-0 items-center gap-6 border-b border-[var(--border)] px-6">
        <span className="text-lg font-extrabold tracking-tight">
          Trading<span className="text-[var(--muted)]">OS</span>
        </span>
        <nav className="flex rounded-xl bg-[var(--bg)] p-1">
          {(
            [
              ["sessions", "Sessions"],
              ["rules", "Prop firm rules"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              onClick={() => setTab(v)}
              className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition-all ${
                tab === v ? "bg-[var(--panel-2)] text-[var(--text)] shadow-[0_1px_4px_rgba(0,0,0,0.35)]" : "text-[var(--muted)] hover:text-[var(--text)]"
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <SyncStatus status={syncStatus} />
          <UserMenu />
        </div>
      </header>

      <main key={tab} className="fade-up mx-auto w-full max-w-6xl flex-1 px-6 py-10">
        {tab === "rules" ? (
          <>
            <h1 className="text-3xl font-extrabold tracking-tight">Prop firm rules</h1>
            <p className="mb-8 mt-1.5 text-[var(--muted)]">Everything the simulator enforces, so you don’t have to think about it during a backtest.</p>
            <RulesGuide />
          </>
        ) : (
          <>
            <div className="mb-8 flex items-end justify-between">
              <div>
                <h1 className="text-3xl font-extrabold tracking-tight">Your sessions</h1>
                <p className="mt-1.5 text-[var(--muted)]">Replay past markets bar by bar on a practice prop account.</p>
              </div>
              <button onClick={() => setCreating(true)} className="btn-primary">
                + New session
              </button>
            </div>

            {!sorted.length && !creating && (
              <div className="card p-12 text-center text-[var(--muted)]">No sessions yet. Start one to replay the market.</div>
            )}

            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {sorted.map((s) => (
                <SessionCard key={s.id} session={s} timeZone={timeZone} onOpen={() => onOpen(s.id)} onDelete={() => onDelete(s.id)} />
              ))}
            </div>
          </>
        )}
      </main>

      {creating && (
        <NewSessionDialog
          onClose={() => setCreating(false)}
          onCreate={(s) => {
            setCreating(false);
            onCreate(s);
          }}
        />
      )}
    </div>
  );
}

function SessionCard({ session: s, timeZone, onOpen, onDelete }: { session: Session; timeZone: string; onOpen: () => void; onDelete: () => void }) {
  const rules = resolveRules(s.account);
  const l = s.ledger;
  const profit = l.balance - rules.startBalance;
  const wins = l.closed.filter((t) => (t.pnl ?? 0) > 0).length;
  const target = rules.profitTarget;
  const status =
    l.status === "failed"
      ? { text: "Failed", cls: "bg-[#ff453a22] text-[#ff453a]" }
      : l.status === "passed"
        ? { text: "Passed", cls: "bg-[#30d15822] text-[#30d158]" }
        : { text: "In progress", cls: "bg-[var(--hover)] text-[var(--muted)]" };
  const symbols = [...new Set(s.layout.cells.map((c) => c.symbol))];
  return (
    <div className="card card-hover group flex flex-col p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-bold">{s.name}</div>
          <div className="text-xs text-[var(--muted)]">{rules.title}</div>
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${status.cls}`}>{status.text}</span>
      </div>
      <div className="mt-3 flex flex-wrap gap-1">
        {symbols.map((sym) => (
          <span key={sym} className="rounded-full bg-[var(--hover)] px-2 py-0.5 text-[11px] font-semibold">
            {sym.replace("1!", "")}
          </span>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
        <div>
          <div className="text-[var(--muted)]">Balance</div>
          <div className="font-semibold tabular-nums">{money(l.balance)}</div>
        </div>
        <div>
          <div className="text-[var(--muted)]">P&amp;L</div>
          <div className="font-bold tabular-nums" style={{ color: profit >= 0 ? "#30d158" : "#ff453a" }}>
            {money(profit, true)}
          </div>
        </div>
        <div>
          <div className="text-[var(--muted)]">Trades</div>
          <div className="font-semibold tabular-nums">
            {l.closed.length}
            {l.closed.length ? <span className="font-normal text-[var(--muted)]"> · {Math.round((wins / l.closed.length) * 100)}% won</span> : null}
          </div>
        </div>
      </div>
      {target !== null && (
        <div className="saber-track mt-4" title={`Profit target ${money(target)}`}>
          <div className="saber" style={{ width: `${Math.min(100, Math.max(0, (profit / target) * 100))}%`, ["--saber" as string]: "#30d158" }} />
        </div>
      )}
      <div className="mt-3 text-[11px] text-[var(--muted)]">
        {formatDateTime(s.startTime * 1000, timeZone)} → {formatDateTime(s.now * 1000, timeZone)}
      </div>
      <div className="mt-4 flex gap-2">
        <button onClick={onOpen} className="btn-primary flex-1">
          {l.status === "failed" ? "Review" : "Continue"}
        </button>
        <button
          onClick={() => confirm(`Delete "${s.name}" and its trades? This can't be undone.`) && onDelete()}
          className="rounded-xl px-3 text-sm font-semibold text-[var(--muted)] transition-colors hover:bg-[#ff453a1a] hover:text-[#ff453a]"
          title="Delete this session"
        >
          Delete
        </button>
      </div>
    </div>
  );
}

/** A weekday morning in New York, `daysAgo` back. */
function nyMorning(daysAgo: number, hh = 8, mm = 0) {
  const now = Date.now() / 1000;
  let t = now - daysAgo * DAY;
  for (let i = 0; i < 7; i++) {
    const wall = toLocalInput(t, NY);
    const d = new Date(`${wall.slice(0, 10)}T00:00:00Z`).getUTCDay();
    if (d !== 0 && d !== 6) break;
    t -= DAY;
  }
  const date = toLocalInput(t, NY).slice(0, 10);
  return fromLocalInput(`${date}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`, NY);
}

function NewSessionDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (s: Session) => void }) {
  const [account, setAccount] = useState<AccountConfig>(defaultAccountConfig);
  const [symbols, setSymbols] = useState<string[]>(["NQ1!", "ES1!", "YM1!"]);
  const [interval, setInterval] = useState<Interval>("5m");
  const [start, setStart] = useState(() => toLocalInput(nyMorning(14), NY));
  const [name, setName] = useState("");
  const [openedAt] = useState(() => Date.now() / 1000);
  const set = (patch: Partial<AccountConfig>) => setAccount((a) => ({ ...a, ...patch }));

  const startTime = fromLocalInput(start, NY);
  const age = openedAt - startTime;
  const anyFutures = symbols.some(isFutures);
  const detail = !anyFutures ? "1-minute" : age < 28 * DAY ? "1-minute" : age < 58 * DAY ? "5-minute" : age < 727 * DAY ? "1-hour" : "daily";
  const problem = !symbols.length
    ? "Pick at least one market."
    : !isFinite(startTime)
      ? "Pick a start date."
      : age < DAY
        ? "Start at least a day in the past, so there's something to replay."
        : null;
  const rules = resolveRules(account);
  const autoName = `${symbols.map((s) => s.replace("1!", "").replace("USDT", "")).join(" · ")} — ${planName(account).replace("Lucid ", "")}`;

  const toggle = (sym: string) =>
    setSymbols((all) => (all.includes(sym) ? all.filter((s) => s !== sym) : all.length >= 4 ? all : [...all, sym]));
  const random = () => {
    const maxDays = anyFutures ? 700 : 1500;
    const days = 2 + Math.floor(Math.random() * maxDays);
    const hours = [3, 8, 9, 10][Math.floor(Math.random() * 4)];
    setStart(toLocalInput(nyMorning(days, hours, hours === 9 ? 30 : 0), NY));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onMouseDown={onClose}>
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-[760px] flex-col rounded-xl border border-[var(--border)] bg-[var(--panel)] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] px-6 py-4">
          <h2 className="text-lg font-semibold">New backtest session</h2>
          <button onClick={onClose} className="text-xl text-[var(--muted)] hover:text-[var(--text)]">
            ✕
          </button>
        </div>

        <div className="grid flex-1 grid-cols-2 gap-6 overflow-y-auto px-6 py-5 text-sm">
          {/* Account */}
          <section className="flex flex-col gap-3">
            <Title>Account</Title>
            <div className="grid grid-cols-5 gap-1">
              {PLANS.map((p) => (
                <button
                  key={p.id}
                  title={p.blurb}
                  onClick={() => set({ plan: p.id, size: p.id === "pro" && account.size === 25 ? 50 : account.size })}
                  className={`rounded-lg border py-1.5 text-xs ${account.plan === p.id ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"}`}
                >
                  {p.name}
                </button>
              ))}
            </div>
            <p className="-mt-1 text-xs text-[var(--muted)]">{PLANS.find((p) => p.id === account.plan)!.blurb}</p>

            {account.plan === "custom" ? (
              <div className="grid grid-cols-2 gap-2">
                <Num label="Starting balance" value={account.customBalance} onChange={(customBalance) => set({ customBalance })} />
                <Num label="Profit target (0 = none)" value={account.customTarget} onChange={(customTarget) => set({ customTarget })} />
                <Num label="Max loss, trailing (0 = none)" value={account.customMaxLoss} onChange={(customMaxLoss) => set({ customMaxLoss })} />
                <Num label="Daily loss limit (0 = none)" value={account.customDailyLoss} onChange={(customDailyLoss) => set({ customDailyLoss })} />
              </div>
            ) : (
              <>
                <div className="grid grid-cols-4 gap-1">
                  {ACCOUNT_SIZES.filter((s) => account.plan !== "pro" || s !== 25).map((s) => (
                    <button
                      key={s}
                      onClick={() => set({ size: s })}
                      className={`rounded-lg border py-1.5 font-semibold ${account.size === s ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)] text-[var(--muted)]"}`}
                    >
                      ${s}K
                    </button>
                  ))}
                </div>
                {account.plan !== "direct" && (
                  <div className="grid grid-cols-2 gap-1">
                    {(["evaluation", "funded"] as const).map((st) => (
                      <button
                        key={st}
                        onClick={() => set({ stage: st })}
                        className={`rounded-lg border py-1.5 text-xs capitalize ${account.stage === st ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)] text-[var(--muted)]"}`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                )}
                {account.plan !== "direct" && (
                  <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
                    <input type="checkbox" checked={account.dll} onChange={(e) => set({ dll: e.target.checked })} className="accent-[var(--accent)]" />
                    Daily loss limit
                  </label>
                )}
                {account.plan === "daily" && (
                  <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
                    Drawdown
                    <select
                      value={account.drawdown}
                      onChange={(e) => set({ drawdown: e.target.value as AccountConfig["drawdown"] })}
                      className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-1 py-0.5"
                    >
                      <option value="eod">End-of-day trailing</option>
                      <option value="intraday">Intraday trailing</option>
                    </select>
                  </label>
                )}
              </>
            )}

            <div className="rounded-xl bg-[var(--bg)] p-3 text-xs">
              <div className="mb-1 font-medium">{rules.title}</div>
              <Rule label="Starting balance" value={money(rules.startBalance)} />
              {rules.profitTarget !== null && <Rule label="Profit target" value={money(rules.profitTarget)} />}
              {rules.drawdown !== "none" && (
                <Rule label={`Max loss (${rules.drawdown === "intraday" ? "intraday" : "end-of-day"} trailing)`} value={money(rules.maxLoss)} />
              )}
              {rules.dailyLoss !== null && <Rule label="Daily loss limit (soft)" value={money(rules.dailyLoss)} />}
              {rules.consistencyToPass !== null && <Rule label="Consistency to pass" value={`${Math.round(rules.consistencyToPass * 100)}%`} />}
              {rules.consistencyForPayout !== null && <Rule label="Consistency for payouts" value={`${Math.round(rules.consistencyForPayout * 100)}%`} />}
              {isFinite(rules.maxMinis) && <Rule label="Max size" value={`${rules.maxMinis} minis / ${rules.maxMinis * 10} micros`} />}
              {rules.flatAt1645 && <Rule label="Flat by" value="4:45 PM ET" />}
              <Rule label="Commission" value="$1.75 mini · $0.50 micro / side" />
            </div>
          </section>

          {/* Markets & replay */}
          <section className="flex flex-col gap-3">
            <Title>Markets (up to 4 charts)</Title>
            <div className="flex flex-wrap gap-1">
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  onClick={() => setSymbols(p.symbols)}
                  className={`rounded-full border px-2.5 py-0.5 text-xs ${
                    p.symbols.join() === symbols.join() ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-2">
              {INSTRUMENT_GROUPS.map((g) => (
                <div key={g}>
                  <div className="mb-1 text-[11px] uppercase tracking-wide text-[var(--muted)]">{g}</div>
                  <div className="flex flex-wrap gap-1">
                    {INSTRUMENTS.filter((i) => i.group === g).map((i) => {
                      const on = symbols.includes(i.symbol);
                      return (
                        <button
                          key={i.symbol}
                          title={i.name}
                          onClick={() => toggle(i.symbol)}
                          className={`rounded-lg border px-2 py-1 text-xs ${on ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--bg)]" : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"}`}
                        >
                          {i.symbol}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            <div className="text-xs text-[var(--muted)]">
              Charts: {symbols.map((s) => `${s} (${instrument(s).name})`).join(", ") || "none"}
            </div>

            <Title>Timeframe</Title>
            <div className="flex flex-wrap gap-1">
              {TIMEFRAMES.map((iv) => (
                <button
                  key={iv}
                  onClick={() => setInterval(iv)}
                  className={`rounded-lg border px-2 py-1 text-xs ${interval === iv ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)] text-[var(--muted)]"}`}
                >
                  {intervalLabel(iv)}
                </button>
              ))}
            </div>
            <p className="-mt-1 text-[11px] text-[var(--muted)]">You can change it, and each chart&apos;s market, at any time.</p>

            <Title>Start (New York time)</Title>
            <div className="flex gap-2">
              <input
                type="datetime-local"
                value={start}
                max={toLocalInput(openedAt - DAY, NY)}
                onChange={(e) => setStart(e.target.value)}
                className="h-8 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 outline-none focus:border-[var(--accent)]"
              />
              <button onClick={random} className="rounded-lg border border-[var(--border)] px-3 text-xs hover:bg-[var(--hover)]" title="A random weekday">
                🎲 Random
              </button>
            </div>
            <div className="flex flex-wrap gap-1">
              {[
                ["Last week", 7],
                ["2 weeks ago", 14],
                ["3 weeks ago", 21],
                ["2 months ago", 60],
                ["6 months ago", 182],
                ["1 year ago", 365],
              ].map(([label, d]) => (
                <button
                  key={label}
                  onClick={() => setStart(toLocalInput(nyMorning(d as number), NY))}
                  className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
                >
                  {label}
                </button>
              ))}
            </div>
            <div className={`rounded-xl p-2 text-xs ${detail === "1-minute" ? "bg-[#30d15818] text-[#30d158]" : "bg-[#f7a60018] text-[#f7c46c]"}`}>
              Bar detail at this date: <b>{detail}</b>.{" "}
              {anyFutures
                ? "Free futures data has 1-minute bars for the last 4 weeks, 5-minute for 2 months, hourly for 2 years and daily before that. Fills are only as fine as that."
                : "Crypto has 1-minute bars for its whole history."}
            </div>

            <Title>Name</Title>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={autoName}
              className="h-8 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 outline-none focus:border-[var(--accent)]"
            />
          </section>
        </div>

        <div className="flex items-center gap-3 border-t border-[var(--border)] px-6 py-4">
          {problem && <span className="text-xs text-[#ff6961]">{problem}</span>}
          <button onClick={onClose} className="ml-auto rounded-xl border border-[var(--border)] px-4 py-2 text-sm hover:bg-[var(--hover)]">
            Cancel
          </button>
          <button
            disabled={!!problem}
            onClick={() =>
              onCreate(createSession({ name: name.trim() || autoName, account, startTime, symbols, interval }))
            }
            className="btn-primary disabled:opacity-40"
          >
            Start session
          </button>
        </div>
      </div>
    </div>
  );
}

function Title({ children }: { children: React.ReactNode }) {
  return <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{children}</h3>;
}

function Rule({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2 py-0.5">
      <span className="text-[var(--muted)]">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function Num({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-[var(--muted)]">
      {label}
      <input
        type="number"
        value={value}
        min={0}
        onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
        className="h-9 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-semibold text-[var(--text)] outline-none transition-colors focus:border-[var(--muted)]"
      />
    </label>
  );
}
