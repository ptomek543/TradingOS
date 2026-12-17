import { commissionFor, instrument, roundToTick } from "../market/instruments";
import type { OrderRequest, OrderType, Side } from "./engine";

export type Sizing = "contracts" | "riskPct" | "riskUsd";
export type StopUnit = "price" | "ticks" | "points" | "usd";
export type TargetUnit = StopUnit | "rr";
export type BeUnit = "ticks" | "rr";

/** The order ticket's fields, as typed (strings so half-typed numbers survive). */
export type Ticket = {
  side: Side;
  type: OrderType;
  price: string;
  sizing: Sizing;
  qty: string;
  riskPct: string;
  riskUsd: string;
  slOn: boolean;
  slUnit: StopUnit;
  sl: string;
  tpOn: boolean;
  tpUnit: TargetUnit;
  tp: string;
  beOn: boolean;
  beUnit: BeUnit;
  be: string;
};

export const defaultTicket = (): Ticket => ({
  side: "buy",
  type: "market",
  price: "",
  sizing: "riskPct",
  qty: "1",
  riskPct: "0.5",
  riskUsd: "250",
  slOn: true,
  slUnit: "ticks",
  sl: "40",
  tpOn: true,
  tpUnit: "rr",
  tp: "2",
  beOn: false,
  beUnit: "rr",
  be: "1",
});

export type TicketPreview = {
  entry: number;
  qty: number;
  sl?: number;
  tp?: number;
  /** Dollars lost at the stop / made at the target, commissions included. */
  loss?: number;
  profit?: number;
  rr?: number;
  commission: number;
  /** Why the ticket can't be sent as it is. */
  problem: string | null;
  request: OrderRequest | null;
};

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

/**
 * Works out the order from the ticket: entry, stop and target prices, and the
 * size from the risk (size = risk ÷ (stop distance × $ per point), rounded
 * down to whole contracts, at least 1).
 */
export function previewTicket(t: Ticket, symbol: string, market: number | undefined, balance: number): TicketPreview {
  const inst = instrument(symbol);
  const s = t.side === "buy" ? 1 : -1;
  const empty = (problem: string): TicketPreview => ({ entry: market ?? 0, qty: 0, commission: 0, problem, request: null });
  if (market === undefined) return empty("No price yet: step the replay forward first.");
  const entry = t.type === "market" ? market : num(t.price);
  if (!(entry > 0)) return empty("Enter the order's price.");

  const manualQty = num(t.qty);
  // Stop distance in price, given a size (needed when the stop is set in dollars).
  const stopDist = (qty: number): number | undefined => {
    if (!t.slOn) return undefined;
    const v = num(t.sl);
    if (!(v > 0)) return NaN;
    switch (t.slUnit) {
      case "price":
        return (entry - v) * s;
      case "ticks":
        return v * inst.tick;
      case "points":
        return v;
      case "usd":
        return qty > 0 ? v / (qty * inst.pointValue) : NaN;
    }
  };

  // Size.
  let qty: number;
  if (t.sizing === "contracts") qty = manualQty;
  else {
    if (!t.slOn) return empty("Risk-based size needs a stop loss.");
    if (t.slUnit === "usd") return empty("With risk-based size, set the stop in price, ticks or points.");
    const dist = stopDist(1)!;
    if (!(dist > 0)) return empty("The stop loss must be on the losing side of the entry.");
    const risk = t.sizing === "riskPct" ? (balance * num(t.riskPct)) / 100 : num(t.riskUsd);
    if (!(risk > 0)) return empty("Enter the risk.");
    const raw = risk / (dist * inst.pointValue);
    qty = inst.qtyStep >= 1 ? Math.max(1, Math.floor(raw)) : Math.max(inst.qtyStep, Math.floor(raw / inst.qtyStep) * inst.qtyStep);
    qty = Math.round(qty * 1000) / 1000;
  }
  if (!(qty > 0)) return empty("Enter a size.");
  if (inst.qtyStep >= 1 && !Number.isInteger(qty)) return empty("Futures trade in whole contracts.");

  const dist = stopDist(qty);
  if (dist !== undefined && !(dist > 0)) return empty("The stop loss must be on the losing side of the entry.");
  const sl = dist !== undefined ? roundToTick(inst, entry - s * dist) : undefined;

  let tp: number | undefined;
  if (t.tpOn) {
    const v = num(t.tp);
    if (!(v > 0)) return empty("Enter the take profit.");
    let d: number;
    switch (t.tpUnit) {
      case "price":
        d = (v - entry) * s;
        break;
      case "ticks":
        d = v * inst.tick;
        break;
      case "points":
        d = v;
        break;
      case "usd":
        d = v / (qty * inst.pointValue);
        break;
      case "rr":
        if (dist === undefined) return empty("A take profit in R needs a stop loss.");
        d = v * dist;
        break;
    }
    if (!(d > 0)) return empty("The take profit must be on the winning side of the entry.");
    tp = roundToTick(inst, entry + s * d);
  }

  let beTrigger: number | undefined;
  if (t.beOn) {
    const v = num(t.be);
    if (!(v > 0)) return empty("Enter when to move the stop to break-even.");
    if (t.beUnit === "rr") {
      if (dist === undefined) return empty("Break-even in R needs a stop loss.");
      beTrigger = v * dist;
    } else beTrigger = v * inst.tick;
  }

  const commission = 2 * commissionFor(inst, qty, entry);
  const loss = sl !== undefined ? Math.abs(entry - sl) * qty * inst.pointValue + commission : undefined;
  const profit = tp !== undefined ? Math.abs(tp - entry) * qty * inst.pointValue - commission : undefined;
  const rr = sl !== undefined && tp !== undefined ? Math.abs(tp - entry) / Math.abs(entry - sl) : undefined;

  return {
    entry,
    qty,
    sl,
    tp,
    loss,
    profit,
    rr,
    commission,
    problem: null,
    request: {
      symbol,
      side: t.side,
      type: t.type,
      qty,
      price: t.type === "market" ? undefined : roundToTick(inst, entry),
      sl,
      tp,
      beTrigger,
    },
  };
}

/** Ticket fields from a long/short position drawing: entry, target, stop. */
export function ticketFromPosition(t: Ticket, side: Side, entry: number, target: number, stop: number, market: number): Ticket {
  const type: OrderType = Math.abs(entry - market) < 1e-9 ? "market" : (side === "buy") === entry < market ? "limit" : "stop";
  return {
    ...t,
    side,
    type,
    price: String(entry),
    slOn: true,
    slUnit: "price",
    sl: String(stop),
    tpOn: true,
    tpUnit: "price",
    tp: String(target),
  };
}
