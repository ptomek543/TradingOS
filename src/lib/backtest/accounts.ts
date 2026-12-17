/*
 * Prop-firm account presets. The numbers follow Lucid Trading's published
 * rules (support.lucidtrading.com, as of December 2026). TradingOS isn't
 * affiliated with Lucid; these are for practice only.
 */

export type AccountSize = 25 | 50 | 100 | 150;
export const ACCOUNT_SIZES: AccountSize[] = [25, 50, 100, 150];

export type PlanId = "flex" | "pro" | "daily" | "direct" | "custom";
export type Stage = "evaluation" | "funded";
export type DrawdownKind = "eod" | "intraday" | "none";

/** What the user picks when creating a session. */
export type AccountConfig = {
  plan: PlanId;
  size: AccountSize;
  stage: Stage;
  /** Daily loss limit on (Flex, Pro and Daily let you choose; Direct always has it). */
  dll: boolean;
  /** LucidDaily only: intraday or end-of-day trailing drawdown. */
  drawdown: "eod" | "intraday";
  /** Best day's share of total profit, as a fraction (Flex / Daily evaluations). */
  consistency: number;
  /** Custom accounts: starting balance. */
  customBalance: number;
  /** Custom accounts: optional rules (0 = off). */
  customMaxLoss: number;
  customDailyLoss: number;
  customTarget: number;
};

export const defaultAccountConfig = (): AccountConfig => ({
  plan: "flex",
  size: 50,
  stage: "evaluation",
  dll: true,
  drawdown: "eod",
  consistency: 0.4,
  customBalance: 50000,
  customMaxLoss: 0,
  customDailyLoss: 0,
  customTarget: 0,
});

/** The rules the simulator enforces, resolved from an AccountConfig. */
export type Rules = {
  title: string;
  startBalance: number;
  /** Evaluation profit target (passing needs this and the consistency rule). */
  profitTarget: number | null;
  drawdown: DrawdownKind;
  /** Max loss limit amount. */
  maxLoss: number;
  /** The floor stops trailing (locks at start + $100) once the balance reaches this. */
  trailUntil: number | null;
  lockedFloor: number | null;
  /** Daily loss limit: a soft breach (flattened and locked until the next session). */
  dailyLoss: number | null;
  /** Funded Pro / Direct: above `trailUntil` the DLL becomes 60% of the best end-of-day profit. */
  scaleDll: boolean;
  /** Evaluation: the best day may be at most this share of the total profit to pass. */
  consistencyToPass: number | null;
  /** Funded: same rule, needed for a payout. */
  consistencyForPayout: number | null;
  /** Most contracts open at once, in minis (10 micros = 1 mini). */
  maxMinis: number;
  /** Funded Flex: contracts allowed by profit, [profit from, minis]. */
  scaling: [number, number][] | null;
  /** Flatten at 4:45 PM ET; no trading until 6 PM ET. */
  flatAt1645: boolean;
  payout: PayoutRules | null;
  notes: string[];
};

export type PayoutRules = {
  /** Flex: profitable days needed per payout, each at least `minDayProfit`. */
  profitableDays?: number;
  minDayProfit?: number;
  /** Profit needed since the last payout. */
  minCycleProfit?: number;
  /** Balance that must stay in the account (the buffer). */
  buffer?: number;
  /** Payout cap: a fixed amount, or a share of the cycle's profit. */
  maxAmount: number | null;
  maxShareOfProfit?: number;
  minAmount: number;
  split: number;
};

const idx = (size: AccountSize) => ACCOUNT_SIZES.indexOf(size);
const pick = <T>(size: AccountSize, values: [T, T, T, T]) => values[idx(size)];

/** Evaluation and Flex/Pro/Daily funded: same targets, loss limits and sizes. */
const TARGET: [number, number, number, number] = [1250, 3000, 6000, 9000];
const MLL: [number, number, number, number] = [1000, 2000, 3000, 4500];
const MAX_MINIS: [number, number, number, number] = [2, 4, 6, 10];
/** Lucid publishes these for Pro and Daily; Flex's are assumed to match. */
const DLL: [number, number, number, number] = [600, 1200, 1800, 2700];
const PRO_DLL: [number | null, number, number, number] = [null, 1200, 1800, 2700];
const DIRECT_MLL: [number, number, number, number] = [1000, 2000, 3500, 5000];
const DIRECT_DLL: [number | null, number, number, number] = [null, 1200, 2100, 3000];

/** Funded Flex scaling plan: minis allowed from each profit level. */
const FLEX_SCALING: Record<AccountSize, [number, number][]> = {
  25: [[0, 1], [1000, 2]],
  50: [[0, 2], [1000, 3], [2000, 4]],
  100: [[0, 3], [1000, 4], [2000, 5], [3000, 6]],
  150: [[0, 4], [1000, 5], [2000, 6], [3000, 8], [4500, 10]],
};

export const PLANS: { id: PlanId; name: string; blurb: string }[] = [
  { id: "flex", name: "Flex", blurb: "End-of-day drawdown, 40% consistency to pass, scaling plan when funded" },
  { id: "pro", name: "Pro", blurb: "End-of-day drawdown, no consistency to pass, full size when funded" },
  { id: "daily", name: "Daily", blurb: "Intraday or end-of-day drawdown, daily payouts when funded" },
  { id: "direct", name: "Direct", blurb: "Straight to funded, 20% consistency for payouts" },
  { id: "custom", name: "Custom", blurb: "Any balance, your own limits (or none)" },
];

export function planName(c: AccountConfig) {
  if (c.plan === "custom") return `Custom $${c.customBalance.toLocaleString("en-US")}`;
  const plan = PLANS.find((p) => p.id === c.plan)!.name;
  const stage = c.plan === "direct" ? "Funded" : c.stage === "funded" ? "Funded" : "Evaluation";
  return `Lucid ${plan} ${c.size}K · ${stage}`;
}

export function resolveRules(c: AccountConfig): Rules {
  if (c.plan === "custom") {
    const start = Math.max(100, c.customBalance);
    return {
      title: planName(c),
      startBalance: start,
      profitTarget: c.customTarget > 0 ? c.customTarget : null,
      drawdown: c.customMaxLoss > 0 ? "eod" : "none",
      maxLoss: c.customMaxLoss,
      trailUntil: null,
      lockedFloor: null,
      dailyLoss: c.customDailyLoss > 0 ? c.customDailyLoss : null,
      scaleDll: false,
      consistencyToPass: null,
      consistencyForPayout: null,
      maxMinis: Infinity,
      scaling: null,
      flatAt1645: false,
      payout: null,
      notes: [],
    };
  }

  const start = c.size * 1000;
  const funded = c.plan === "direct" || c.stage === "funded";
  const maxLoss = c.plan === "direct" ? pick(c.size, DIRECT_MLL) : pick(c.size, MLL);
  const base: Rules = {
    title: planName(c),
    startBalance: start,
    profitTarget: funded ? null : pick(c.size, TARGET),
    drawdown: "eod",
    maxLoss,
    trailUntil: start + maxLoss + 100,
    lockedFloor: start + 100,
    dailyLoss: null,
    scaleDll: false,
    consistencyToPass: null,
    consistencyForPayout: null,
    maxMinis: pick(c.size, MAX_MINIS),
    scaling: null,
    flatAt1645: true,
    payout: null,
    notes: ["Flat by 4:45 PM ET: open trades are closed then (not a breach). Trading reopens at 6 PM ET."],
  };

  switch (c.plan) {
    case "flex":
      if (c.dll) base.dailyLoss = pick(c.size, DLL);
      if (!funded) {
        base.consistencyToPass = c.consistency;
      } else {
        base.scaling = FLEX_SCALING[c.size];
        base.payout = {
          profitableDays: 5,
          minDayProfit: pick(c.size, [100, 150, 200, 250]),
          maxAmount: pick(c.size, [1000, 2000, 2500, 3000]),
          maxShareOfProfit: 0.5,
          minAmount: 500,
          split: 0.9,
        };
        base.notes.push("A payout locks the drawdown floor at start + $100.");
      }
      if (c.dll) base.notes.push("Lucid doesn't publish Flex's daily loss amounts; Pro/Daily amounts are used.");
      break;
    case "pro":
      if (c.dll) base.dailyLoss = pick(c.size, PRO_DLL);
      if (funded) {
        base.scaleDll = c.dll;
        base.consistencyForPayout = 0.4;
        base.payout = {
          minCycleProfit: pick(c.size, [250, 500, 750, 1000]),
          buffer: base.trailUntil!,
          maxAmount: pick(c.size, [1000, 2000, 2500, 3000]),
          minAmount: 500,
          split: 0.9,
        };
      }
      break;
    case "daily":
      if (c.dll) base.dailyLoss = pick(c.size, DLL);
      base.drawdown = c.drawdown;
      if (!funded) base.consistencyToPass = c.consistency;
      else {
        base.payout = { buffer: base.trailUntil!, maxAmount: null, minAmount: 500, split: 0.9 };
        base.notes.push("Funded Daily accounts must be flat 1 minute before to 1 minute after major US news (not simulated).");
      }
      break;
    case "direct":
      base.dailyLoss = pick(c.size, DIRECT_DLL);
      base.scaleDll = true;
      base.consistencyForPayout = 0.2;
      base.payout = {
        minCycleProfit: pick(c.size, [1500, 3000, 6000, 9000]),
        maxAmount: pick(c.size, [1000, 2000, 2500, 3000]),
        minAmount: 500,
        split: 0.9,
      };
      break;
  }
  return base;
}

/** Minis allowed right now (funded Flex scales with profit). */
export function allowedMinis(rules: Rules, profit: number) {
  if (!rules.scaling) return rules.maxMinis;
  let n = rules.scaling[0][1];
  for (const [from, minis] of rules.scaling) if (profit >= from) n = minis;
  return n;
}
