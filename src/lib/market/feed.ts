import type { Candle, Interval } from "./types";

export type FeedEvent = { type: "reset" } | { type: "update"; candles: Candle[] };
export type FeedNotice = { kind: "error" | "info"; text: string } | null;

/** What a chart draws from: a symbol's bars up to the replay clock. */
export interface BarFeed {
  readonly data: Candle[];
  readonly symbol: string;
  readonly interval: Interval;
  listen(fn: (e: FeedEvent) => void): () => void;
}

type Range = { from: number; to: number };

/**
 * Keeps charts scrolled/zoomed together and shares the hovered time.
 * Logical ranges (bar indexes) for charts drawing the same bars; time ranges
 * for charts of different symbols.
 */
export class ChartLink {
  private rangeListeners = new Set<(r: Range, source: object) => void>();
  private timeListeners = new Set<(r: Range, source: object) => void>();
  private hoverListeners = new Set<(time: number | null, source: object) => void>();

  onRange(fn: (r: Range, source: object) => void) {
    this.rangeListeners.add(fn);
    return () => void this.rangeListeners.delete(fn);
  }
  publishRange(r: Range, source: object) {
    this.rangeListeners.forEach((l) => l(r, source));
  }
  /** Visible time range, in unix seconds (unshifted). */
  onTimeRange(fn: (r: Range, source: object) => void) {
    this.timeListeners.add(fn);
    return () => void this.timeListeners.delete(fn);
  }
  publishTimeRange(r: Range, source: object) {
    this.timeListeners.forEach((l) => l(r, source));
  }
  onHover(fn: (time: number | null, source: object) => void) {
    this.hoverListeners.add(fn);
    return () => void this.hoverListeners.delete(fn);
  }
  publishHover(time: number | null, source: object) {
    this.hoverListeners.forEach((l) => l(time, source));
  }
}
