import { isFutures } from "./futures";

export type Instrument = {
  symbol: string;
  name: string;
  group: "Indices" | "Metals" | "Energy" | "Crypto";
  /** Smallest price step. */
  tick: number;
  /** Dollars per 1.0 move in price, per contract (crypto: per coin). */
  pointValue: number;
  /** Micro contracts count as a tenth of a mini toward contract limits. */
  micro?: boolean;
  /** Crypto trades in fractional coins. */
  qtyStep: number;
  /** Default commission per side: dollars per contract, or a fraction of the trade's value for crypto. */
  commission: number;
  commissionKind: "perContract" | "percent";
};

const fut = (
  symbol: string,
  name: string,
  group: Instrument["group"],
  tick: number,
  pointValue: number,
  micro = false,
): Instrument => ({
  symbol,
  name,
  group,
  tick,
  pointValue,
  micro,
  qtyStep: 1,
  // Lucid's published commissions: $1.75 per side for minis, $0.50 for micros.
  commission: micro ? 0.5 : 1.75,
  commissionKind: "perContract",
});

const coin = (symbol: string, name: string, tick: number): Instrument => ({
  symbol,
  name,
  group: "Crypto",
  tick,
  pointValue: 1,
  qtyStep: 0.001,
  commission: 0.0004,
  commissionKind: "percent",
});

export const INSTRUMENTS: Instrument[] = [
  fut("NQ1!", "E-mini Nasdaq-100", "Indices", 0.25, 20),
  fut("MNQ1!", "Micro E-mini Nasdaq-100", "Indices", 0.25, 2, true),
  fut("ES1!", "E-mini S&P 500", "Indices", 0.25, 50),
  fut("MES1!", "Micro E-mini S&P 500", "Indices", 0.25, 5, true),
  fut("YM1!", "E-mini Dow", "Indices", 1, 5),
  fut("MYM1!", "Micro E-mini Dow", "Indices", 1, 0.5, true),
  fut("RTY1!", "E-mini Russell 2000", "Indices", 0.1, 50),
  fut("M2K1!", "Micro E-mini Russell 2000", "Indices", 0.1, 5, true),
  fut("GC1!", "Gold", "Metals", 0.1, 100),
  fut("MGC1!", "Micro Gold", "Metals", 0.1, 10, true),
  fut("SI1!", "Silver", "Metals", 0.005, 5000),
  fut("CL1!", "Crude Oil", "Energy", 0.01, 1000),
  fut("MCL1!", "Micro Crude Oil", "Energy", 0.01, 100, true),
  fut("NG1!", "Natural Gas", "Energy", 0.001, 10000),
  coin("BTCUSDT", "Bitcoin", 0.01),
  coin("ETHUSDT", "Ethereum", 0.01),
  coin("SOLUSDT", "Solana", 0.01),
  coin("XRPUSDT", "XRP", 0.0001),
  coin("BNBUSDT", "BNB", 0.01),
  coin("DOGEUSDT", "Dogecoin", 0.00001),
];

export const INSTRUMENT_GROUPS = ["Indices", "Metals", "Energy", "Crypto"] as const;

/** The instrument for a symbol; unknown crypto pairs get crypto defaults. */
export function instrument(symbol: string): Instrument {
  return (
    INSTRUMENTS.find((i) => i.symbol === symbol) ??
    (isFutures(symbol) ? fut(symbol, symbol, "Indices", 0.25, 1) : coin(symbol, symbol, 0.01))
  );
}

/** Ticks in a price distance. */
export const toTicks = (inst: Instrument, distance: number) => Math.round(distance / inst.tick);

/** Rounds a price to the instrument's tick. */
export function roundToTick(inst: Instrument, price: number) {
  const r = Math.round(price / inst.tick) * inst.tick;
  return Number(r.toFixed(priceDecimals(inst)));
}

export function priceDecimals(inst: Instrument) {
  const s = String(inst.tick);
  return s.includes(".") ? s.split(".")[1].length : 0;
}

/** Commission for one side of a trade. */
export function commissionFor(inst: Instrument, qty: number, price: number, perSide = inst.commission) {
  return inst.commissionKind === "percent" ? qty * price * inst.pointValue * perSide : qty * perSide;
}

/** Contracts counted against a prop limit, in minis (10 micros = 1 mini). */
export const miniEquivalent = (inst: Instrument, qty: number) => (inst.micro ? qty / 10 : qty);

/** Micro contract of a mini future (same index, a tenth of the size). */
const MICROS: Record<string, string> = {
  "NQ1!": "MNQ1!",
  "ES1!": "MES1!",
  "YM1!": "MYM1!",
  "RTY1!": "M2K1!",
  "GC1!": "MGC1!",
  "CL1!": "MCL1!",
};
const MINIS = Object.fromEntries(Object.entries(MICROS).map(([mini, micro]) => [micro, mini]));

export const microOf = (symbol: string): string | null => MICROS[symbol] ?? (MINIS[symbol] ? symbol : null);

/** Symbol whose bars price `symbol`: micros follow their mini's chart, so both fill at the same prices. */
export const dataSymbol = (symbol: string) => MINIS[symbol] ?? symbol;
