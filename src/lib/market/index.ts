import { getCryptoRange } from "./binance";
import { getFuturesRange, isFutures } from "./futures";
import { dataSymbol } from "./instruments";
import type { Candle, Interval } from "./types";

/** Historical bars of any symbol between `from` and `to` (unix seconds). */
export function fetchRange(symbol: string, interval: Interval, from: number, to: number): Promise<Candle[]> {
  symbol = dataSymbol(symbol);
  return isFutures(symbol) ? getFuturesRange(symbol, interval, from, to) : getCryptoRange(symbol, interval, from, to);
}
