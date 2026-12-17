import { instrument, priceDecimals } from "./market/instruments";

/** A price with the instrument's decimals (NQ 21,450.25, CL 71.42, BTC 97,120.50). */
export function formatPrice(n: number, symbol?: string) {
  if (symbol) {
    const d = priceDecimals(instrument(symbol));
    return n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  if (n >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (n >= 1) return n.toFixed(2);
  return n.toPrecision(4);
}

/** Dollars: $1,234.50, -$80.00. */
export function money(n: number, signed = false) {
  const s = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n < 0) return `-$${s}`;
  return `${signed && n > 0 ? "+" : ""}$${s}`;
}

/** Quantity: whole contracts, or coins to 3 decimals. */
export const qtyText = (q: number) => (Number.isInteger(q) ? String(q) : q.toFixed(3).replace(/0+$/, ""));

/** 3h 12m, 45m, 2d 4h. */
export function duration(sec: number) {
  const m = Math.round(sec / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}
