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
import { INSTRUMENT_GROUPS, INSTRUMENTS } from "@/lib/market/instruments";
import { isFutures } from "@/lib/market/futures";
import type { Interval } from "@/lib/market/types";
import type { SyncStatus as SyncState } from "@/lib/sync";
import { formatDateTime } from "@/lib/time";
import { fromLocalInput, toLocalInput } from "./ReplayControls";
import { RulesGuide } from "./RulesGuide";

const NY = "America/New_York";
const DAY = 86400;

/** Sessions open on this timeframe; change it any time from the top bar. */
const DEFAULT_INTERVAL: Interval = "5m";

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

type Picker = "account" | "markets" | null;

function NewSessionDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (s: Session) => void }) {
  const [account, setAccount] = useState<AccountConfig | null>(null);
  const [symbols, setSymbols] = useState<string[]>([]);
  const [open, setOpen] = useState<Picker>("account");
  const [start, setStart] = useState(() => toLocalInput(nyMorning(14), NY));
  const [name, setName] = useState("");
  const [openedAt] = useState(() => Date.now() / 1000);
  const set = (patch: Partial<AccountConfig>) => setAccount((a) => (a ? { ...a, ...patch } : a));
  const toggleOpen = (p: Picker) => setOpen((o) => (o === p ? null : p));

  const startTime = fromLocalInput(start, NY);
  const age = openedAt - startTime;
  const anyFutures = symbols.some(isFutures);
  const problem = !account
    ? "Choose an account."
    : !symbols.length
      ? "Choose at least one market."
      : !isFinite(startTime)
        ? "Pick a start date."
        : age < DAY
          ? "Start at least a day in the past, so there’s something to replay."
          : null;
  const autoName = account
    ? `${symbols.map((s) => s.replace("1!", "").replace("USDT", "")).join(" · ")} — ${planName(account).replace("Lucid ", "")}`
    : "";

  const toggle = (sym: string) =>
    setSymbols((all) => (all.includes(sym) ? all.filter((s) => s !== sym) : all.length >= 4 ? all : [...all, sym]));
  const random = () => {
    const maxDays = anyFutures ? 700 : 1500;
    const days = 2 + Math.floor(Math.random() * maxDays);
    const hours = [3, 8, 9, 10][Math.floor(Math.random() * 4)];
    setStart(toLocalInput(nyMorning(days, hours, hours === 9 ? 30 : 0), NY));
  };
  const pickAccount = (plan: AccountConfig["plan"], size: AccountConfig["size"]) => {
    setAccount((a) => ({ ...(a ?? defaultAccountConfig()), plan, size, stage: plan === "direct" ? "funded" : (a?.stage ?? "evaluation") }));
    setOpen(symbols.length ? null : "markets");
  };

  return (
    <div className="fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onMouseDown={onClose}>
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="pop-in flex max-h-[92vh] w-[480px] flex-col rounded-[24px] border border-[var(--border)] bg-[var(--panel)] shadow-[0_30px_90px_rgba(0,0,0,0.65)]"
      >
        <div className="flex items-center justify-between px-6 pb-2 pt-5">
          <h2 className="text-xl font-extrabold tracking-tight">New session</h2>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--text)]"
          >
            ✕
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-6 py-3 text-sm">
          {/* Account */}
          <Field
            label="Account"
            open={open === "account"}
            onToggle={() => toggleOpen("account")}
            value={account ? planName({ ...account, stage: "evaluation" }).replace("Lucid ", "").replace(" · Evaluation", "") : null}
            placeholder="Choose an account"
          >
            {PLANS.map((plan) => (
              <div key={plan.id} className="pb-1">
                <div className="px-3 pb-1 pt-2 text-[11px] font-semibold text-[var(--muted)]">{plan.name}</div>
                {plan.id === "custom" ? (
                  <Option selected={account?.plan === "custom"} onClick={() => pickAccount("custom", 50)} title="Custom" sub={plan.blurb} />
                ) : (
                  ACCOUNT_SIZES.filter((size) => plan.id !== "pro" || size !== 25).map((size) => {
                    const r = resolveRules({ ...defaultAccountConfig(), plan: plan.id, size, stage: plan.id === "direct" ? "funded" : "evaluation" });
                    return (
                      <Option
                        key={size}
                        selected={account?.plan === plan.id && account.size === size}
                        onClick={() => pickAccount(plan.id, size)}
                        title={`${plan.name} ${size}K`}
                        sub={`${r.profitTarget !== null ? `${money(r.profitTarget)} target · ` : ""}${money(r.maxLoss)} max loss${r.dailyLoss !== null ? ` · ${money(r.dailyLoss)} daily` : ""}`}
                      />
                    );
                  })
                )}
              </div>
            ))}
          </Field>

          {account && (
            <div className="fade-up -mt-1 flex flex-col gap-2">
              {account.plan === "custom" ? (
                <div className="grid grid-cols-2 gap-2">
                  <Num label="Starting balance" value={account.customBalance} onChange={(customBalance) => set({ customBalance })} />
                  <Num label="Profit target (0 = none)" value={account.customTarget} onChange={(customTarget) => set({ customTarget })} />
                  <Num label="Max loss, trailing (0 = none)" value={account.customMaxLoss} onChange={(customMaxLoss) => set({ customMaxLoss })} />
                  <Num label="Daily loss limit (0 = none)" value={account.customDailyLoss} onChange={(customDailyLoss) => set({ customDailyLoss })} />
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  {account.plan !== "direct" && (
                    <Seg
                      value={account.stage}
                      options={[
                        ["evaluation", "Evaluation"],
                        ["funded", "Funded"],
                      ]}
                      onChange={(stage) => set({ stage })}
                    />
                  )}
                  {account.plan === "daily" && (
                    <Seg
                      value={account.drawdown}
                      options={[
                        ["eod", "End-of-day"],
                        ["intraday", "Intraday"],
                      ]}
                      onChange={(drawdown) => set({ drawdown })}
                    />
                  )}
                  {account.plan !== "direct" && (
                    <Seg
                      value={account.dll ? "on" : "off"}
                      options={[
                        ["on", "Daily limit"],
                        ["off", "No daily limit"],
                      ]}
                      onChange={(v) => set({ dll: v === "on" })}
                    />
                  )}
                </div>
              )}
            </div>
          )}

          {/* Markets */}
          <Field
            label="Markets"
            hint="up to 4"
            open={open === "markets"}
            onToggle={() => toggleOpen("markets")}
            value={symbols.length ? symbols.map((s) => s.replace("1!", "")).join(" · ") : null}
            placeholder="Choose markets"
          >
            {INSTRUMENT_GROUPS.map((g) => (
              <div key={g} className="pb-1">
                <div className="px-3 pb-1 pt-2 text-[11px] font-semibold text-[var(--muted)]">{g}</div>
                {INSTRUMENTS.filter((i) => i.group === g && !i.micro).map((i) => {
                  const on = symbols.includes(i.symbol);
                  return (
                    <Option
                      key={i.symbol}
                      selected={on}
                      disabled={!on && symbols.length >= 4}
                      onClick={() => toggle(i.symbol)}
                      title={i.symbol.replace("1!", "")}
                      sub={i.name}
                      check
                    />
                  );
                })}
              </div>
            ))}
          </Field>

          {/* Start */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-[var(--muted)]">Start · New York time</span>
            <div className="flex gap-2">
              <input
                type="datetime-local"
                value={start}
                max={toLocalInput(openedAt - DAY, NY)}
                onChange={(e) => setStart(e.target.value)}
                className="h-11 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 font-semibold outline-none transition-colors focus:border-[var(--muted)]"
              />
              <button
                onClick={random}
                className="rounded-xl bg-[var(--hover)] px-4 text-xs font-semibold transition-colors hover:bg-[var(--panel-2)]"
                title="A random weekday"
              >
                Random
              </button>
            </div>
            <div className="flex flex-wrap gap-1">
              {[
                ["Last week", 7],
                ["2 weeks ago", 14],
                ["1 month ago", 30],
                ["6 months ago", 182],
                ["1 year ago", 365],
              ].map(([label, d]) => (
                <button
                  key={label}
                  onClick={() => setStart(toLocalInput(nyMorning(d as number), NY))}
                  className="rounded-full bg-[var(--bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--muted)] transition-colors hover:text-[var(--text)]"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Name */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-[var(--muted)]">Name · optional</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={autoName || "Named after the markets and account"}
              className="h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 font-semibold outline-none transition-colors placeholder:font-medium placeholder:text-[var(--muted)] focus:border-[var(--muted)]"
            />
          </div>
        </div>

        <div className="flex flex-col gap-2 px-6 pb-6 pt-3">
          <button
            disabled={!!problem}
            onClick={() =>
              account && onCreate(createSession({ name: name.trim() || autoName, account, startTime, symbols, interval: DEFAULT_INTERVAL }))
            }
            className="btn-primary h-11 w-full text-[15px] disabled:opacity-35"
          >
            Start session
          </button>
          <span className="h-4 text-center text-xs text-[var(--muted)]">{problem}</span>
        </div>
      </div>
    </div>
  );
}

/** A field that rolls open into a scrollable list of choices. */
function Field({
  label,
  hint,
  value,
  placeholder,
  open,
  onToggle,
  children,
}: {
  label: string;
  hint?: string;
  value: string | null;
  placeholder: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold text-[var(--muted)]">
        {label}
        {hint && <span className="font-medium opacity-70"> · {hint}</span>}
      </span>
      <div className={`overflow-hidden rounded-2xl border bg-[var(--bg)] transition-colors ${open ? "border-[var(--muted)]" : "border-[var(--border)]"}`}>
        <button onClick={onToggle} className="flex h-11 w-full items-center justify-between gap-2 px-3 text-left">
          <span className={`truncate font-semibold ${value ? "" : "text-[var(--muted)]"}`}>{value ?? placeholder}</span>
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            className={`shrink-0 text-[var(--muted)] transition-transform duration-300 ${open ? "rotate-180" : ""}`}
          >
            <path d="M3 4.5l3 3 3-3" />
          </svg>
        </button>
        <div className={`grid transition-[grid-template-rows] duration-300 ease-out ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
          <div className="min-h-0 overflow-hidden">
            <div className="max-h-64 overflow-y-auto border-t border-[var(--border)] px-1 pb-1">{children}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Option({
  title,
  sub,
  selected,
  disabled,
  check,
  onClick,
}: {
  title: string;
  sub: string;
  selected: boolean;
  disabled?: boolean;
  check?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors disabled:opacity-35 ${
        selected ? "bg-[var(--hover)]" : "hover:bg-[var(--hover)]"
      }`}
    >
      {check && (
        <span
          className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border transition-colors ${
            selected ? "border-[var(--text)] bg-[var(--text)] text-[var(--bg)]" : "border-[var(--border)]"
          }`}
        >
          {selected && (
            <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2.5 6.2l2.4 2.4 4.6-5" />
            </svg>
          )}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block truncate text-[11px] text-[var(--muted)]">{sub}</span>
      </span>
      {!check && selected && (
        <svg width="14" height="14" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
          <path d="M2.5 6.2l2.4 2.4 4.6-5" />
        </svg>
      )}
    </button>
  );
}

function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-xl bg-[var(--bg)] p-0.5">
      {options.map(([v, label]) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          className={`rounded-[10px] px-3 py-1.5 text-xs font-semibold transition-all ${
            value === v ? "bg-[var(--panel-2)] text-[var(--text)] shadow-[0_1px_4px_rgba(0,0,0,0.35)]" : "text-[var(--muted)] hover:text-[var(--text)]"
          }`}
        >
          {label}
        </button>
      ))}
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
