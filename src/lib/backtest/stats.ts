import { tzOffset } from "../time";
import type { Trade } from "./engine";

/** Trades within this many R of zero (or within the fees when there's no stop) count as break-even. */
const BE_R = 0.1;

export type Stats = {
  count: number;
  wins: number;
  losses: number;
  breakeven: number;
  net: number;
  winRate: number;
  profitFactor: number;
  expectancy: number;
  avgWin: number;
  avgLoss: number;
  avgR: number | null;
  best: number;
  worst: number;
  maxDrawdown: number;
  maxWinStreak: number;
  maxLossStreak: number;
  avgHold: number;
  fees: number;
  /** Balance after each closed trade. */
  curve: number[];
  /** Net P&L by weekday of entry (Mon..Sun, in the display time zone). */
  byWeekday: number[];
};

export function computeStats(trades: Trade[], startBalance: number, timeZone: string): Stats {
  const outcome = (t: Trade) => {
    const pnl = t.pnl ?? 0;
    const flat = t.risk ? Math.abs(pnl / t.risk) < BE_R : Math.abs(pnl) <= t.commission;
    return flat ? 0 : Math.sign(pnl);
  };
  let wins = 0;
  let losses = 0;
  let breakeven = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let streak = 0;
  let maxWinStreak = 0;
  let maxLossStreak = 0;
  let bal = startBalance;
  let peak = startBalance;
  let maxDrawdown = 0;
  const curve = [startBalance];
  const byWeekday = [0, 0, 0, 0, 0, 0, 0];
  const rs: number[] = [];
  let hold = 0;
  let fees = 0;

  for (const t of trades) {
    const pnl = t.pnl ?? 0;
    const o = outcome(t);
    if (o > 0) {
      wins++;
      grossWin += pnl;
      streak = streak > 0 ? streak + 1 : 1;
    } else if (o < 0) {
      losses++;
      grossLoss -= pnl;
      streak = streak < 0 ? streak - 1 : -1;
    } else breakeven++;
    maxWinStreak = Math.max(maxWinStreak, streak);
    maxLossStreak = Math.max(maxLossStreak, -streak);
    bal += pnl;
    peak = Math.max(peak, bal);
    maxDrawdown = Math.max(maxDrawdown, peak - bal);
    curve.push(bal);
    const wall = t.entryTime + tzOffset(t.entryTime, timeZone);
    const dow = (Math.floor(wall / 86400) + 3) % 7; // the epoch was a Thursday; Monday = 0
    byWeekday[dow] += pnl;
    if (t.risk) rs.push(pnl / t.risk);
    hold += (t.exitTime ?? t.entryTime) - t.entryTime;
    fees += t.commission;
  }
  const count = trades.length;
  const decided = wins + losses;
  const net = bal - startBalance;
  return {
    count,
    wins,
    losses,
    breakeven,
    net,
    winRate: decided ? wins / decided : 0,
    profitFactor: grossLoss ? grossWin / grossLoss : grossWin ? Infinity : 0,
    expectancy: count ? net / count : 0,
    avgWin: wins ? grossWin / wins : 0,
    avgLoss: losses ? grossLoss / losses : 0,
    avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
    best: count ? Math.max(...trades.map((t) => t.pnl ?? 0)) : 0,
    worst: count ? Math.min(...trades.map((t) => t.pnl ?? 0)) : 0,
    maxDrawdown,
    maxWinStreak,
    maxLossStreak,
    avgHold: count ? hold / count : 0,
    fees,
    curve,
    byWeekday,
  };
}
