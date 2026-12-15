"use client";

import { useEffect, useState } from "react";
import { providerFor } from "./index";
import { NoDataFeedError, type Candle, type Interval } from "./types";

export type FeedEvent = { type: "reset" } | { type: "update"; candles: Candle[] };
export type FeedNotice = { kind: "error" | "info"; text: string } | null;

/**
 * The bars of the symbol/timeframe on screen, shared by every chart in the
 * layout. Live ticks are batched to one update per animation frame, so the
 * charts redraw as often as the screen can show it and no more.
 */
export class CandleFeed {
  data: Candle[] = [];
  symbol = "";
  interval: Interval = "1h";
  private listeners = new Set<(e: FeedEvent) => void>();
  private pending = new Map<number, Candle>();
  private frame = 0;
  private generation = 0;
  private unsubscribe?: () => void;

  listen(fn: (e: FeedEvent) => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private emit(e: FeedEvent) {
    this.listeners.forEach((l) => l(e));
  }

  /** Loads history then streams; calls `onNotice` with problems to show. */
  load(symbol: string, interval: Interval, onNotice: (n: FeedNotice) => void) {
    this.stop();
    const gen = ++this.generation;
    this.symbol = symbol;
    this.interval = interval;
    this.data = [];
    this.emit({ type: "reset" });

    const provider = providerFor(symbol);
    provider
      .getCandles(symbol, interval)
      .then((bars) => {
        if (gen !== this.generation) return;
        onNotice(null);
        this.data = bars;
        this.emit({ type: "reset" });
        this.unsubscribe = provider.subscribe(symbol, interval, (c) => {
          if (gen !== this.generation) return;
          this.pending.set(c.time, c);
          this.frame ||= requestAnimationFrame(() => this.flush());
        });
      })
      .catch((e: unknown) => {
        if (gen !== this.generation) return;
        if (e instanceof NoDataFeedError) onNotice({ kind: "info", text: e.message });
        else onNotice({ kind: "error", text: `Could not load ${symbol}: ${e instanceof Error ? e.message : String(e)}` });
      });
  }

  private flush() {
    this.frame = 0;
    const applied: Candle[] = [];
    for (const c of [...this.pending.values()].sort((a, b) => a.time - b.time)) {
      const last = this.data.at(-1);
      if (last && c.time < last.time) continue;
      if (last && c.time === last.time) this.data[this.data.length - 1] = c;
      else this.data.push(c);
      applied.push(c);
    }
    this.pending.clear();
    if (applied.length) this.emit({ type: "update", candles: applied });
  }

  stop() {
    this.generation++;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.pending.clear();
  }
}

/** One feed for the workspace, reloaded whenever symbol or timeframe changes. */
export function useCandleFeed(symbol: string, interval: Interval) {
  const [feed] = useState(() => new CandleFeed());
  const [notice, setNotice] = useState<FeedNotice>(null);

  useEffect(() => {
    feed.load(symbol, interval, setNotice);
    return () => feed.stop();
  }, [feed, symbol, interval]);

  return { feed, notice };
}

/**
 * Keeps charts in a split layout scrolled/zoomed together and shares the
 * hovered time. Charts use the same bars, so logical ranges line up.
 */
export class ChartLink {
  private rangeListeners = new Set<(r: { from: number; to: number }, source: object) => void>();
  private hoverListeners = new Set<(time: number | null, source: object) => void>();

  onRange(fn: (r: { from: number; to: number }, source: object) => void) {
    this.rangeListeners.add(fn);
    return () => void this.rangeListeners.delete(fn);
  }
  publishRange(r: { from: number; to: number }, source: object) {
    this.rangeListeners.forEach((l) => l(r, source));
  }
  onHover(fn: (time: number | null, source: object) => void) {
    this.hoverListeners.add(fn);
    return () => void this.hoverListeners.delete(fn);
  }
  publishHover(time: number | null, source: object) {
    this.hoverListeners.forEach((l) => l(time, source));
  }
}
