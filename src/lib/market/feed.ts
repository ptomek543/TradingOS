"use client";

import { useEffect, useState } from "react";
import { providerFor } from "./index";
import { NoDataFeedError, type Candle, type Interval } from "./types";

export type FeedEvent = { type: "reset" } | { type: "update"; candles: Candle[] };
export type FeedNotice = { kind: "error" | "info"; text: string } | null;

/** What the charts draw from: the live feed, or bar replay. */
export interface BarFeed {
  readonly data: Candle[];
  readonly symbol: string;
  readonly interval: Interval;
  /** False during bar replay (no countdown, no live price). */
  readonly live: boolean;
  listen(fn: (e: FeedEvent) => void): () => void;
}

/**
 * The bars of the symbol/timeframe on screen, shared by every chart in the
 * layout. Live ticks are batched to one update per animation frame, so the
 * charts redraw as often as the screen can show it and no more.
 */
export class CandleFeed implements BarFeed {
  readonly live = true;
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

/** One feed per chart, reloaded whenever its symbol or timeframe changes. An empty symbol loads nothing. */
export function useCandleFeed(symbol: string, interval: Interval) {
  const [feed] = useState(() => new CandleFeed());
  const [notice, setNotice] = useState<FeedNotice>(null);

  useEffect(() => {
    if (!symbol) return; // unused chart slot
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

/**
 * Bar replay: plays a feed's history forward one bar at a time from a chosen
 * point, like TradingView's Replay. New live bars become available to step
 * into as they arrive.
 */
export class ReplayFeed implements BarFeed {
  readonly live = false;
  data: Candle[] = [];
  playing = false;
  /** Bars per second. */
  speed = 1;
  private listeners = new Set<(e: FeedEvent) => void>();
  private stateListeners = new Set<() => void>();
  private timer?: ReturnType<typeof setInterval>;

  constructor(private source: CandleFeed) {}

  get symbol() {
    return this.source.symbol;
  }
  get interval() {
    return this.source.interval;
  }
  get atEnd() {
    return this.data.length >= this.source.data.length;
  }

  listen(fn: (e: FeedEvent) => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  onState(fn: () => void) {
    this.stateListeners.add(fn);
    return () => void this.stateListeners.delete(fn);
  }
  private changed() {
    this.stateListeners.forEach((l) => l());
  }

  /** Shows bars up to and including the one at `time`. */
  start(time: number) {
    const all = this.source.data;
    let i = all.findIndex((c) => c.time > time);
    if (i === -1) i = all.length;
    this.data = all.slice(0, Math.max(1, i));
    this.listeners.forEach((l) => l({ type: "reset" }));
    this.changed();
  }

  step() {
    const next = this.source.data[this.data.length];
    if (!next) {
      this.pause();
      return false;
    }
    this.data.push(next);
    this.listeners.forEach((l) => l({ type: "update", candles: [next] }));
    if (this.atEnd) this.pause();
    else this.changed();
    return true;
  }

  play() {
    if (this.atEnd) return;
    this.playing = true;
    clearInterval(this.timer);
    this.timer = setInterval(() => this.step(), 1000 / this.speed);
    this.changed();
  }

  pause() {
    this.playing = false;
    clearInterval(this.timer);
    this.changed();
  }

  setSpeed(speed: number) {
    this.speed = speed;
    if (this.playing) this.play();
    else this.changed();
  }

  destroy() {
    clearInterval(this.timer);
    this.listeners.clear();
    this.stateListeners.clear();
  }
}
