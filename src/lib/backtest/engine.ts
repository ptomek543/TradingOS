/*
 * The simulated account: orders, fills, positions and prop-firm rules.
 * Pure data (saved as JSON); the clock calls `processBar` for every bar it
 * plays through, oldest first.
 */
import { tzOffset } from "../time";
import { commissionFor, instrument, miniEquivalent, roundToTick, type Instrument } from "../market/instruments";
import type { Candle } from "../market/types";
import { allowedMinis, type Rules } from "./accounts";

export type Side = "buy" | "sell";
export type OrderType = "market" | "limit" | "stop";
export type ExitReason = "tp" | "sl" | "manual" | "reduce" | "flat" | "dll" | "mll" | "end";

export type Exits = {
  sl?: number;
  tp?: number;
  /** Move the stop to entry once price gets this far in profit (price distance). */
  beTrigger?: number;
};

export type Order = Exits & {
  id: string;
  symbol: string;
  side: Side;
  type: Exclude<OrderType, "market">;
  price: number;
  qty: number;
  createdAt: number;
};

export type Trade = Exits & {
  id: string;
  symbol: string;
  side: Side;
  qty: number;
  entry: number;
  entryTime: number;
  /** Dollars at risk when opened (from the stop), for R multiples. */
  risk?: number;
  /** Commission paid so far on this trade (both sides). */
  commission: number;
  /** Price excursions while open: worst and best price reached. */
  worst: number;
  best: number;
  beDone?: boolean;
  exit?: number;
  exitTime?: number;
  exitReason?: ExitReason;
  /** Gross dollars (before commission). */
  gross?: number;
  /** Net dollars. */
  pnl?: number;
  note?: string;
};

export type LedgerEvent = { at: number; kind: "info" | "warn" | "fail" | "pass"; text: string };

export type Ledger = {
  balance: number;
  orders: Order[];
  open: Trade[];
  closed: Trade[];
  /** Realized net P&L per trading day (key: trading date, 00:00 UTC). */
  days: Record<string, number>;
  /** Trading day the account is in, and its starting balance. */
  day: number;
  dayStartBalance: number;
  /** Highest end-of-day balance (EOD trailing drawdown). */
  eodHigh: number;
  /** Highest equity (intraday trailing drawdown). */
  peakEquity: number;
  /** The trailing floor stopped trailing (locked at start + $100). */
  floorLocked: boolean;
  /** Highest end-of-day profit (LucidScale daily loss limit). */
  bestEodProfit: number;
  /** Trading is locked until this time (daily loss limit hit). */
  lockedUntil: number;
  status: "active" | "passed" | "failed";
  statusText?: string;
  payouts: { at: number; amount: number; profitBefore: number }[];
  /** Start of the current payout cycle (trading date), and balance then. */
  cycleStart: number;
  cycleStartBalance: number;
  events: LedgerEvent[];
  lastPrice: Record<string, number>;
  nextId: number;
};

export function newLedger(rules: Rules, now: number): Ledger {
  const day = tradingDay(now);
  return {
    balance: rules.startBalance,
    orders: [],
    open: [],
    closed: [],
    days: {},
    day,
    dayStartBalance: rules.startBalance,
    eodHigh: rules.startBalance,
    peakEquity: rules.startBalance,
    floorLocked: false,
    bestEodProfit: 0,
    lockedUntil: 0,
    status: "active",
    payouts: [],
    cycleStart: day,
    cycleStartBalance: rules.startBalance,
    events: [],
    lastPrice: {},
    nextId: 1,
  };
}

// ---------------------------------------------------------------------------
// Time: CME trading days run 18:00–17:00 New York time.
// ---------------------------------------------------------------------------
const NY = "America/New_York";
/** New York wall-clock seconds for a UTC time. */
export const nyWall = (t: number) => t + tzOffset(t, NY);
/** Trading date (00:00 UTC of the date the session belongs to). */
export const tradingDay = (t: number) => Math.floor((nyWall(t) + 6 * 3600) / 86400) * 86400;
/** Seconds since New York midnight. */
export const nySecondsOfDay = (t: number) => ((nyWall(t) % 86400) + 86400) % 86400;
const FLAT_AT = 16 * 3600 + 45 * 60;
const REOPEN_AT = 18 * 3600;
/** 4:45–6:00 PM ET: prop accounts must be flat and can't trade. */
export const inFlatWindow = (t: number) => {
  const s = nySecondsOfDay(t);
  return s >= FLAT_AT && s < REOPEN_AT;
};
/** UTC time of the next 6 PM ET at or after `t`. */
export function nextReopen(t: number) {
  const wall = nyWall(t);
  let target = Math.floor(wall / 86400) * 86400 + REOPEN_AT;
  if (target <= wall) target += 86400;
  return t + (target - wall);
}

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------
const dir = (side: Side) => (side === "buy" ? 1 : -1);

export function grossPnl(inst: Instrument, side: Side, qty: number, entry: number, exit: number) {
  return (exit - entry) * dir(side) * qty * inst.pointValue;
}

/** Open P&L of a trade at `price` (after the entry commission, before the exit one). */
export const openPnl = (t: Trade, price: number) => grossPnl(instrument(t.symbol), t.side, t.qty, t.entry, price);

export function equity(l: Ledger) {
  return l.balance + l.open.reduce((sum, t) => sum + openPnl(t, l.lastPrice[t.symbol] ?? t.entry), 0);
}

/** Today's P&L: realized since the day started plus open P&L. */
export const dayPnl = (l: Ledger) => equity(l) - l.dayStartBalance;

/** Where the max loss limit is now (the balance/equity must stay above it), or null without one. */
export function lossFloor(l: Ledger, r: Rules) {
  if (r.drawdown === "none" || !r.maxLoss) return null;
  if (l.floorLocked && r.lockedFloor !== null) return r.lockedFloor;
  const high = r.drawdown === "intraday" ? l.peakEquity : l.eodHigh;
  const floor = high - r.maxLoss;
  return r.lockedFloor !== null ? Math.min(floor, r.lockedFloor) : floor;
}

/** The daily loss limit in force today, or null. */
export function dailyLimit(l: Ledger, r: Rules) {
  if (!r.dailyLoss) return null;
  if (r.scaleDll && r.trailUntil !== null && l.eodHigh >= r.trailUntil) {
    return Math.max(r.dailyLoss, 0.6 * l.bestEodProfit);
  }
  return r.dailyLoss;
}

export function openMinis(l: Ledger) {
  return l.open.reduce((sum, t) => sum + miniEquivalent(instrument(t.symbol), t.qty), 0);
}

/** Profit days within the current payout cycle, today included. */
export function cycleDays(l: Ledger) {
  return Object.entries(l.days)
    .filter(([d]) => Number(d) >= l.cycleStart)
    .map(([d, pnl]) => ({ day: Number(d), pnl }));
}

/** Best day's share of the total profit (0–1), for consistency rules. Null while there's no profit. */
export function consistencyRatio(l: Ledger, sinceCycle = false) {
  const days = sinceCycle ? cycleDays(l) : Object.entries(l.days).map(([d, pnl]) => ({ day: Number(d), pnl }));
  const total = days.reduce((s, d) => s + d.pnl, 0);
  if (total <= 0) return null;
  return Math.max(...days.map((d) => d.pnl)) / total;
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------
export type OrderRequest = Exits & {
  symbol: string;
  side: Side;
  type: OrderType;
  qty: number;
  /** Limit / stop price. */
  price?: number;
};

const log = (l: Ledger, at: number, kind: LedgerEvent["kind"], text: string) => {
  l.events.push({ at, kind, text });
  if (l.events.length > 300) l.events.splice(0, l.events.length - 300);
};

const newId = (l: Ledger, prefix: string) => `${prefix}${l.nextId++}`;

/** Why an order can't be placed now, or null. */
export function orderBlocker(l: Ledger, r: Rules, req: OrderRequest, now: number): string | null {
  if (l.status === "failed") return "This account has failed. Start a new session to keep practicing.";
  if (!(req.qty > 0)) return "Enter a size above zero.";
  if (now < l.lockedUntil) return "Daily loss limit hit: trading is locked until 6 PM ET.";
  if (r.flatAt1645 && inFlatWindow(now)) return "Prop accounts can't trade from 4:45 to 6:00 PM ET.";
  if (l.lastPrice[req.symbol] === undefined) return "No price yet: press play or step forward first.";
  const price = l.lastPrice[req.symbol];
  if (req.type !== "market") {
    if (!(req.price! > 0)) return "Enter a price.";
    const above = req.price! > price;
    if (req.type === "limit" && req.side === "buy" && above) return "A buy limit must be below the market price.";
    if (req.type === "limit" && req.side === "sell" && !above) return "A sell limit must be above the market price.";
    if (req.type === "stop" && req.side === "buy" && !above) return "A buy stop must be above the market price.";
    if (req.type === "stop" && req.side === "sell" && above) return "A sell stop must be below the market price.";
  }
  const entry = req.type === "market" ? price : req.price!;
  const s = dir(req.side);
  if (req.sl !== undefined && (req.sl - entry) * s >= 0) return `The stop loss must be ${req.side === "buy" ? "below" : "above"} the entry.`;
  if (req.tp !== undefined && (req.tp - entry) * s <= 0) return `The take profit must be ${req.side === "buy" ? "above" : "below"} the entry.`;
  return sizeBlocker(l, r, req.symbol, req.side, req.qty);
}

function sizeBlocker(l: Ledger, r: Rules, symbol: string, side: Side, qty: number) {
  if (!isFinite(r.maxMinis)) return null;
  const inst = instrument(symbol);
  // An opposite order first closes what's open on the symbol (netting).
  const opposite = l.open.filter((t) => t.symbol === symbol && t.side !== side).reduce((s, t) => s + t.qty, 0);
  const adds = Math.max(0, qty - opposite);
  const reduces = Math.min(qty, opposite);
  const after = openMinis(l) - miniEquivalent(inst, reduces) + miniEquivalent(inst, adds);
  const limit = allowedMinis(r, l.balance - r.startBalance);
  if (after > limit + 1e-9) {
    return `Too big: this account allows ${limit} mini${limit === 1 ? "" : "s"} (or ${limit * 10} micros) open at once.`;
  }
  return null;
}

/** Places an order. Market orders fill at once at the last price. Returns an error message, or null. */
export function placeOrder(l: Ledger, r: Rules, req: OrderRequest, now: number): string | null {
  const blocked = orderBlocker(l, r, req, now);
  if (blocked) return blocked;
  if (req.type === "market") {
    fill(l, req, l.lastPrice[req.symbol], now);
    return null;
  }
  l.orders.push({
    id: newId(l, "o"),
    symbol: req.symbol,
    side: req.side,
    type: req.type,
    price: req.price!,
    qty: req.qty,
    sl: req.sl,
    tp: req.tp,
    beTrigger: req.beTrigger,
    createdAt: now,
  });
  return null;
}

export function cancelOrder(l: Ledger, id: string) {
  l.orders = l.orders.filter((o) => o.id !== id);
}

export function modifyOrder(l: Ledger, id: string, patch: Partial<Pick<Order, "price" | "sl" | "tp" | "qty">>) {
  l.orders = l.orders.map((o) => (o.id === id ? { ...o, ...patch } : o));
}

export function modifyTrade(l: Ledger, id: string, patch: Partial<Pick<Trade, "sl" | "tp" | "note">>) {
  l.open = l.open.map((t) => (t.id === id ? { ...t, ...patch } : t));
}

/** Fills an order: first closes opposite trades on the symbol (oldest first), then opens the rest. */
function fill(l: Ledger, req: Omit<OrderRequest, "type"> & { type?: OrderType }, price: number, now: number) {
  const inst = instrument(req.symbol);
  price = roundToTick(inst, price);
  let qty = req.qty;
  for (const t of l.open.filter((x) => x.symbol === req.symbol && x.side !== req.side)) {
    if (qty <= 0) break;
    const take = Math.min(qty, t.qty);
    closeTrade(l, t.id, price, now, "reduce", take);
    qty = round(qty - take);
  }
  if (qty <= 0) return;
  const commission = commissionFor(inst, qty, price);
  const trade: Trade = {
    id: newId(l, "t"),
    symbol: req.symbol,
    side: req.side,
    qty,
    entry: price,
    entryTime: now,
    sl: req.sl,
    tp: req.tp,
    beTrigger: req.beTrigger,
    commission,
    worst: price,
    best: price,
    risk: req.sl !== undefined ? Math.abs(price - req.sl) * qty * inst.pointValue : undefined,
  };
  l.balance -= commission;
  addDayPnl(l, now, -commission);
  l.open.push(trade);
}

const round = (n: number) => Math.round(n * 1e8) / 1e8;

/** Closes all or part (`qty`) of an open trade at `price`. */
export function closeTrade(l: Ledger, id: string, price: number, now: number, reason: ExitReason, qty?: number) {
  const t = l.open.find((x) => x.id === id);
  if (!t) return;
  const inst = instrument(t.symbol);
  price = roundToTick(inst, price);
  const q = Math.min(t.qty, qty ?? t.qty);
  const share = q / t.qty;
  const exitCommission = commissionFor(inst, q, price);
  const gross = grossPnl(inst, t.side, q, t.entry, price);
  const entryCommission = t.commission * share;
  const closed: Trade = {
    ...t,
    id: q < t.qty ? newId(l, "t") : t.id,
    qty: q,
    risk: t.risk !== undefined ? t.risk * share : undefined,
    commission: entryCommission + exitCommission,
    exit: price,
    exitTime: now,
    exitReason: reason,
    gross,
    pnl: gross - entryCommission - exitCommission,
  };
  l.balance += gross - exitCommission;
  addDayPnl(l, now, gross - exitCommission);
  l.closed.push(closed);
  if (q < t.qty) {
    l.open = l.open.map((x) =>
      x.id === id
        ? { ...x, qty: round(x.qty - q), commission: x.commission - entryCommission, risk: x.risk !== undefined ? x.risk * (1 - share) : undefined }
        : x,
    );
  } else l.open = l.open.filter((x) => x.id !== id);
}

export function closeAll(l: Ledger, now: number, reason: ExitReason, symbol?: string) {
  for (const t of [...l.open]) {
    if (symbol && t.symbol !== symbol) continue;
    closeTrade(l, t.id, l.lastPrice[t.symbol] ?? t.entry, now, reason);
  }
}

/** Stop to entry (plus commissions don't count: plain break-even on price). */
export function breakEven(l: Ledger, id: string) {
  l.open = l.open.map((t) => (t.id === id ? { ...t, sl: t.entry, beDone: true } : t));
}

function addDayPnl(l: Ledger, at: number, amount: number) {
  const key = String(tradingDay(at));
  l.days[key] = (l.days[key] ?? 0) + amount;
}

// ---------------------------------------------------------------------------
// The clock plays bars through here
// ---------------------------------------------------------------------------

/**
 * Plays one bar of `symbol` (bars arrive in time order across symbols): rolls
 * the trading day, fills pending orders, runs stops and targets, and checks
 * the account rules. `end` is when the bar closes.
 */
export function processBar(l: Ledger, r: Rules, symbol: string, bar: Candle, end: number) {
  rollDay(l, r, bar.time);

  // Prop accounts: flat by 4:45 PM ET; nothing fills until 6 PM.
  if (r.flatAt1645 && inFlatWindow(bar.time)) {
    if (l.open.length || l.orders.length) {
      l.lastPrice[symbol] = bar.open;
      if (l.open.length) log(l, bar.time, "info", "4:45 PM ET: open trades closed (accounts must be flat overnight).");
      closeAll(l, bar.time, "flat");
      if (l.orders.length) log(l, bar.time, "info", "4:45 PM ET: pending orders cancelled.");
      l.orders = [];
    }
    l.lastPrice[symbol] = bar.close;
    return;
  }
  const locked = bar.time < l.lockedUntil || l.status === "failed";

  // Pending orders.
  if (!locked) {
    for (const o of [...l.orders]) {
      if (o.symbol !== symbol) continue;
      const price = triggerPrice(o, bar);
      if (price === null) continue;
      l.orders = l.orders.filter((x) => x.id !== o.id);
      const lastPrice = l.lastPrice[symbol];
      l.lastPrice[symbol] = price;
      const blocked = sizeBlocker(l, r, symbol, o.side, o.qty);
      if (blocked) {
        log(l, bar.time, "warn", `Order cancelled: ${blocked}`);
        l.lastPrice[symbol] = lastPrice;
        continue;
      }
      fill(l, o, price, bar.time);
    }
  }

  // Stops, targets, break-even and excursions.
  for (const t of [...l.open]) {
    if (t.symbol !== symbol) continue;
    const s = dir(t.side);
    const high = t.side === "buy" ? bar.high : bar.low;
    const low = t.side === "buy" ? bar.low : bar.high;
    const slHit = t.sl !== undefined && (low - t.sl) * s <= 0;
    const tpHit = t.tp !== undefined && (high - t.tp) * s >= 0;
    if (slHit) {
      // Gapped through the stop: out at the open. Both hit in one bar: assume the stop came first.
      const px = (bar.open - t.sl!) * s <= 0 ? bar.open : t.sl!;
      closeTrade(l, t.id, px, end, "sl");
      continue;
    }
    if (tpHit) {
      const px = (bar.open - t.tp!) * s >= 0 ? bar.open : t.tp!;
      closeTrade(l, t.id, px, end, "tp");
      continue;
    }
    const updated = { ...t, best: s > 0 ? Math.max(t.best, bar.high) : Math.min(t.best, bar.low), worst: s > 0 ? Math.min(t.worst, bar.low) : Math.max(t.worst, bar.high) };
    if (t.beTrigger !== undefined && !t.beDone && (updated.best - t.entry) * s >= t.beTrigger) {
      updated.sl = t.entry;
      updated.beDone = true;
      log(l, end, "info", `${t.symbol}: stop moved to break-even.`);
    }
    l.open = l.open.map((x) => (x.id === t.id ? updated : x));
  }

  // Rules, checked at the bar's worst point for open trades, then at its close.
  l.lastPrice[symbol] = bar.close;
  checkRules(l, r, symbol, bar, end);
}

function triggerPrice(o: Order, bar: Candle): number | null {
  if (o.type === "limit") {
    if (o.side === "buy" && bar.low <= o.price) return Math.min(o.price, bar.open);
    if (o.side === "sell" && bar.high >= o.price) return Math.max(o.price, bar.open);
  } else {
    if (o.side === "buy" && bar.high >= o.price) return Math.max(o.price, bar.open);
    if (o.side === "sell" && bar.low <= o.price) return Math.min(o.price, bar.open);
  }
  return null;
}

function checkRules(l: Ledger, r: Rules, symbol: string, bar: Candle, end: number) {
  if (l.status === "failed") return;

  // Worst-case equity inside this bar (adverse extreme for trades on this symbol).
  const worstEquity =
    l.balance +
    l.open.reduce((sum, t) => {
      const px = t.symbol === symbol ? (t.side === "buy" ? bar.low : bar.high) : (l.lastPrice[t.symbol] ?? t.entry);
      return sum + openPnl(t, px);
    }, 0);
  const eq = equity(l);
  l.peakEquity = Math.max(l.peakEquity, eq);
  if (r.drawdown === "intraday" && r.trailUntil !== null && l.peakEquity >= r.trailUntil) l.floorLocked = true;

  const floor = lossFloor(l, r);
  if (floor !== null && worstEquity <= floor) {
    // Out where equity meets the floor (or at the bar's extreme if it gapped through).
    for (const t of l.open.filter((x) => x.symbol === symbol)) {
      const others = l.open.filter((x) => x.id !== t.id).reduce((sum, x) => sum + openPnl(x, l.lastPrice[x.symbol] ?? x.entry), 0);
      const needed = floor - l.balance - others;
      const px = t.entry + needed / (t.qty * instrument(t.symbol).pointValue * dir(t.side));
      closeTrade(l, t.id, Math.min(bar.high, Math.max(bar.low, px)), end, "mll");
    }
    closeAll(l, end, "mll");
    l.orders = [];
    l.status = "failed";
    l.statusText = `Max loss limit hit: equity reached $${fmt(floor)}.`;
    log(l, end, "fail", l.statusText);
    return;
  }

  const dll = dailyLimit(l, r);
  if (dll !== null && worstEquity - l.dayStartBalance <= -dll && end >= l.lockedUntil) {
    closeAll(l, end, "dll");
    l.orders = [];
    l.lockedUntil = nextReopen(end);
    log(l, end, "warn", `Daily loss limit ($${fmt(dll)}) hit: flattened and locked until 6 PM ET. The account is still alive.`);
  }

  checkPass(l, r, end);
}

export function checkPass(l: Ledger, r: Rules, at: number) {
  if (l.status !== "active" || r.profitTarget === null) return;
  const profit = l.balance - r.startBalance;
  if (profit < r.profitTarget) return;
  if (r.consistencyToPass !== null) {
    const ratio = consistencyRatio(l);
    if (ratio !== null && ratio > r.consistencyToPass + 1e-9) return;
  }
  l.status = "passed";
  l.statusText = `Evaluation passed with $${fmt(profit)} profit.`;
  log(l, at, "pass", l.statusText);
}

/** Moves to a new trading day if `t` is in one: end-of-day drawdown updates and the daily lock lift. */
export function rollDay(l: Ledger, r: Rules, t: number) {
  const day = tradingDay(t);
  if (day <= l.day) return;
  // End of the previous day.
  const eodBalance = l.balance;
  l.eodHigh = Math.max(l.eodHigh, eodBalance);
  l.bestEodProfit = Math.max(l.bestEodProfit, eodBalance - r.startBalance);
  if (r.trailUntil !== null && r.drawdown === "eod" && l.eodHigh >= r.trailUntil) l.floorLocked = true;
  l.day = day;
  l.dayStartBalance = equity(l);
}

/** Whether a payout can be taken now, the most that can be taken, and what's missing. */
export function payoutStatus(l: Ledger, r: Rules) {
  const p = r.payout;
  if (!p) return { ok: false, max: 0, reasons: ["No payouts on this account."] };
  const reasons: string[] = [];
  const cycleProfit = l.balance - l.cycleStartBalance;
  if (l.open.length) reasons.push("Close open trades first.");
  if (p.profitableDays) {
    const good = cycleDays(l).filter((d) => d.pnl >= (p.minDayProfit ?? 0)).length;
    if (good < p.profitableDays) reasons.push(`${good} of ${p.profitableDays} days with $${p.minDayProfit}+ profit.`);
  }
  if (p.minCycleProfit && cycleProfit < p.minCycleProfit) reasons.push(`Profit since last payout $${fmt(cycleProfit)} of $${fmt(p.minCycleProfit)} needed.`);
  if (cycleProfit <= 0) reasons.push("No profit since the last payout.");
  if (p.buffer && l.balance <= p.buffer) reasons.push(`Balance must be above $${fmt(p.buffer)}.`);
  if (r.consistencyForPayout !== null) {
    const ratio = consistencyRatio(l, true);
    if (ratio !== null && ratio > r.consistencyForPayout) reasons.push(`Best day is ${Math.round(ratio * 100)}% of profit (max ${Math.round(r.consistencyForPayout * 100)}%).`);
  }
  let max = p.buffer ? l.balance - p.buffer : cycleProfit;
  if (p.maxShareOfProfit) max = Math.min(max, cycleProfit * p.maxShareOfProfit);
  if (p.maxAmount !== null) max = Math.min(max, p.maxAmount);
  max = Math.max(0, Math.floor(max));
  if (max < p.minAmount && !reasons.length) reasons.push(`The most you could take is $${fmt(max)}; the minimum is $${p.minAmount}.`);
  return { ok: reasons.length === 0, max, reasons };
}

export function takePayout(l: Ledger, r: Rules, amount: number, at: number) {
  const s = payoutStatus(l, r);
  if (!s.ok) return s.reasons[0];
  if (amount < (r.payout?.minAmount ?? 0) || amount > s.max) return `Pick an amount between $${r.payout?.minAmount} and $${fmt(s.max)}.`;
  l.payouts.push({ at, amount, profitBefore: l.balance - r.startBalance });
  l.balance -= amount;
  l.dayStartBalance -= amount;
  if (r.payout?.maxShareOfProfit) l.floorLocked = true; // Flex: the floor locks at start + $100
  l.cycleStart = tradingDay(at) + 86400;
  l.cycleStartBalance = l.balance;
  log(l, at, "info", `Payout of $${fmt(amount)} taken (you'd receive $${fmt(amount * (r.payout?.split ?? 1))}).`);
  return null;
}

export const fmt = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
