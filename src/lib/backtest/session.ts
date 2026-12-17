import type { Drawing } from "../drawings";
import { defaultLayout, type Layout } from "../layout";
import type { Interval } from "../market/types";
import type { StochConfig } from "../settings";
import { resolveRules, type AccountConfig } from "./accounts";
import { newLedger, type Ledger } from "./engine";

/** A backtest: an account, a replay clock and its charts. Saved as JSON. */
export type Session = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  account: AccountConfig;
  /** Where the replay began, and where the clock is now (unix seconds). */
  startTime: number;
  now: number;
  layout: Layout;
  /** Bars per second while playing. */
  speed: number;
  /** Replay step; null = the smallest timeframe on screen. */
  step: Interval | null;
  ledger: Ledger;
  stochs: StochConfig[];
  /** Drawings by symbol, kept with the session (levels belong to its dates). */
  drawings?: Record<string, Drawing[]>;
  /** The evaluation this session passed before it became a funded account. */
  evaluation?: { title: string; passedAt: number; ledger: Ledger };
};

const newId = () => Math.random().toString(36).slice(2, 10);

export function createSession(opts: {
  name: string;
  account: AccountConfig;
  startTime: number;
  symbols: string[];
  interval: Interval;
}): Session {
  const rules = resolveRules(opts.account);
  return {
    id: newId(),
    name: opts.name,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    account: opts.account,
    startTime: opts.startTime,
    now: opts.startTime,
    layout: defaultLayout(opts.symbols, opts.interval),
    speed: 4,
    step: null,
    ledger: newLedger(rules, opts.startTime),
    stochs: [],
  };
}

/** Same account and charts, from the same start, with a fresh ledger. */
export function restartSession(s: Session): Session {
  return { ...s, now: s.startTime, updatedAt: Date.now(), ledger: newLedger(resolveRules(s.account), s.startTime) };
}
