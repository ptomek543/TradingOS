import { binance } from "./binance";
import { futures, isFutures } from "./futures";
import type { MarketDataProvider } from "./types";

/** Picks the data source for a symbol. */
export function providerFor(symbol: string): MarketDataProvider {
  return isFutures(symbol) ? futures : binance;
}
