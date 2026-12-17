"use client";

import type { BarFeed, FeedEvent, FeedNotice } from "../market/feed";
import { isFutures } from "../market/futures";
import { dataSymbol } from "../market/instruments";
import { bucketStart, bucketizeFor } from "../market/sessions";
import { intervalLabel, intervalSeconds, type Candle, type Interval } from "../market/types";
import { resolveRules, type Rules } from "./accounts";
import * as engine from "./engine";
import { History, lowerBound } from "./history";
import { restartSession, type Session } from "./session";

const DAY = 86400;

/**
 * The finest bars the replay plays through for a symbol at time `t`. Crypto:
 * 1-minute bars always. Futures (free Yahoo data): 1m for the last ~4 weeks,
 * 5m for ~2 months, 1h for 2 years, daily before that.
 */
export function baseInterval(symbol: string, t: number): Interval {
  if (!isFutures(symbol)) return "1m";
  const age = Date.now() / 1000 - t;
  if (age < 28 * DAY) return "1m";
  if (age < 58 * DAY) return "5m";
  if (age < 727 * DAY) return "1h";
  return "1d";
}

/** How far back the free futures data goes for a timeframe (seconds), or Infinity. */
export function reach(symbol: string, interval: Interval) {
  if (!isFutures(symbol)) return Infinity;
  const size = intervalSeconds(interval);
  if (size % DAY === 0) return Infinity;
  if (size % 3600 === 0) return 729 * DAY;
  if (size % 300 === 0 || size % 120 === 0) return 59 * DAY;
  return 29 * DAY;
}

/** Bars of base data to load ahead of the clock. */
const AHEAD: Record<string, number> = { "1m": 2 * DAY, "5m": 7 * DAY, "1h": 40 * DAY, "1d": 400 * DAY };
/** Bars of history to show behind the clock. */
const LOOKBACK_BARS = 500;

/** One chart's bars: complete bars from history, plus the bar forming at the clock. */
export class SessionFeed implements BarFeed {
  data: Candle[] = [];
  notice: FeedNotice = null;
  /** Which complete timeframe bars the data was built from: rebuilt when more arrive. */
  private builtFrom = "";
  private listeners = new Set<(e: FeedEvent) => void>();
  private noticeListeners = new Set<() => void>();

  constructor(
    readonly symbol: string,
    readonly interval: Interval,
  ) {}

  listen(fn: (e: FeedEvent) => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  onNotice(fn: () => void) {
    this.noticeListeners.add(fn);
    return () => void this.noticeListeners.delete(fn);
  }
  private emit(e: FeedEvent) {
    this.listeners.forEach((l) => l(e));
  }
  setNotice(n: FeedNotice) {
    if (n?.text === this.notice?.text && n?.kind === this.notice?.kind) return;
    this.notice = n;
    this.noticeListeners.forEach((l) => l());
  }

  /** Brings the bars up to `now`. `rebuild` starts over from history (after a jump). */
  sync(history: History, now: number, rebuild: boolean) {
    const { symbol, interval } = this;
    const size = intervalSeconds(interval);
    const base = baseInterval(symbol, now);
    const baseSec = intervalSeconds(base);
    if (size < baseSec || size % baseSec !== 0) {
      this.setNotice({
        kind: "info",
        text: `${intervalLabel(interval)} bars aren't in the free data this far back. Pick ${intervalLabel(base)} or higher, or a later date.`,
      });
      if (this.data.length) {
        this.data = [];
        this.emit({ type: "reset" });
      }
      return;
    }
    const tfStatus = history.status(symbol, interval);
    const baseStatus = history.status(symbol, base);
    const err = tfStatus.error ?? baseStatus.error;
    this.setNotice(err ? { kind: tfStatus.unsupported || baseStatus.unsupported ? "info" : "error", text: err } : null);

    // Base bars that have closed by `now`.
    const baseBars = history.bars(symbol, base);
    const lastIdx = lowerBound(baseBars, now - baseSec + 1) - 1;
    const lastBase = lastIdx >= 0 ? baseBars[lastIdx] : undefined;
    const cur = bucketStart(lastBase ? lastBase.time : now, interval, symbol);
    const tfBars = history.bars(symbol, interval);

    const doneCount = lowerBound(tfBars, cur);
    const builtFrom = `${doneCount}:${tfBars[0]?.time ?? ""}`;
    const last = this.data.at(-1);
    const canExtend = !rebuild && last && last.time <= cur && baseStatus.lo <= last.time && builtFrom === this.builtFrom;
    if (!canExtend) {
      this.builtFrom = builtFrom;
      const done = tfBars.slice(0, doneCount);
      const forming = lastBase ? bucketizeFor(symbol, baseBars.slice(lowerBound(baseBars, cur), lastIdx + 1), interval) : [];
      this.data = [...done, ...forming];
      this.emit({ type: "reset" });
      return;
    }
    // Rebuild the bars from the last one we have up to now from base bars.
    const from = lowerBound(baseBars, last.time);
    const fresh = bucketizeFor(symbol, baseBars.slice(from, lastIdx + 1), interval);
    if (!fresh.length) return;
    const keep = this.data.length - 1;
    const changed = fresh.filter((c, i) => i > 0 || !sameBar(c, this.data[keep]));
    if (!changed.length) return;
    this.data = [...this.data.slice(0, keep), ...fresh];
    this.emit({ type: "update", candles: changed });
  }
}

const sameBar = (a: Candle, b: Candle | undefined) =>
  !!b && a.time === b.time && a.open === b.open && a.high === b.high && a.low === b.low && a.close === b.close && a.volume === b.volume;

export type RunnerState = {
  playing: boolean;
  loading: boolean;
  /** Why playback stopped on its own. */
  message: string | null;
};

/** Plays a session's clock forward, feeding the charts and the account. */
export class Runner {
  readonly history = new History();
  rules: Rules;
  state: RunnerState = { playing: false, loading: false, message: null };
  version = 0;
  private feeds = new Map<string, SessionFeed>();
  private listeners = new Set<() => void>();
  private timer?: ReturnType<typeof setTimeout>;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private busy = false;
  private loadedCells = "";
  private disposed = false;

  constructor(
    public session: Session,
    private save: (s: Session) => void,
  ) {
    this.rules = resolveRules(session.account);
    this.history.onChange(() => {
      this.syncFeeds(false);
      this.setState({ loading: this.anyLoading() });
    });
  }

  // --- subscription (useSyncExternalStore) ----------------------------------
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private changed() {
    this.version++;
    this.listeners.forEach((l) => l());
  }
  private setState(patch: Partial<RunnerState>) {
    this.state = { ...this.state, ...patch };
    this.changed();
  }

  get ledger() {
    return this.session.ledger;
  }
  get now() {
    return this.session.now;
  }

  /** Persists soon (at most once a second while playing). */
  private persist(immediate = false) {
    this.session = { ...this.session, updatedAt: Date.now() };
    clearTimeout(this.saveTimer);
    if (immediate) this.save(this.session);
    else this.saveTimer = setTimeout(() => this.save(this.session), 1000);
  }

  /** The session changed outside the runner (layout, indicators, name). */
  update(patch: Partial<Session>) {
    this.session = { ...this.session, ...patch };
    if (patch.account) this.rules = resolveRules(this.session.account);
    // Only new markets or timeframes need bars; picking the active chart doesn't.
    const cellsKey = (s: Session) => s.layout.cells.map((c) => `${c.symbol}|${c.interval}`).join();
    if (patch.layout && cellsKey(this.session) !== this.loadedCells) {
      this.loadedCells = cellsKey(this.session);
      void this.prepare();
    }
    this.persist(true);
    this.changed();
  }

  // --- charts ----------------------------------------------------------------
  feedFor(cellId: string, symbol: string, interval: Interval): SessionFeed {
    let f = this.feeds.get(cellId);
    if (!f || f.symbol !== symbol || f.interval !== interval) {
      f = new SessionFeed(symbol, interval);
      this.feeds.set(cellId, f);
      f.sync(this.history, this.now, true);
    }
    return f;
  }

  private syncFeeds(rebuild: boolean) {
    const live = new Set(this.session.layout.cells.map((c) => c.id));
    for (const [id, f] of this.feeds) {
      if (!live.has(id)) this.feeds.delete(id);
      else f.sync(this.history, this.now, rebuild);
    }
  }

  /** Symbols the clock plays: those on screen plus any with open trades or orders. */
  symbols() {
    const set = new Set(this.session.layout.cells.map((c) => c.symbol));
    for (const t of this.ledger.open) set.add(t.symbol);
    for (const o of this.ledger.orders) set.add(o.symbol);
    return [...set];
  }

  /** Replay step in seconds: the chosen step, or the smallest timeframe on screen. */
  stepSeconds() {
    const sizes = this.session.layout.cells.map((c) =>
      Math.max(intervalSeconds(c.interval), intervalSeconds(baseInterval(c.symbol, this.now))),
    );
    const auto = Math.min(...sizes);
    return this.session.step ? Math.max(intervalSeconds(this.session.step), 60) : auto;
  }

  private anyLoading() {
    return this.symbols().some((s) => this.history.status(s, baseInterval(s, this.now)).loading);
  }

  /** Loads what the charts and the clock need around `now`. */
  async prepare() {
    const now = this.now;
    const realNow = Date.now() / 1000;
    const jobs: Promise<void>[] = [];
    for (const c of this.session.layout.cells) {
      const size = intervalSeconds(c.interval);
      const from = Math.max(now - LOOKBACK_BARS * size * 1.5, realNow - reach(c.symbol, c.interval) + 3600);
      jobs.push(this.history.ensure(c.symbol, c.interval, from, now));
    }
    for (const s of this.symbols()) {
      const base = baseInterval(s, now);
      const biggest = Math.max(
        DAY,
        ...this.session.layout.cells.filter((c) => c.symbol === s).map((c) => intervalSeconds(c.interval)),
      );
      // Enough base bars to build the bar forming on the biggest timeframe (up to a week).
      const from = now - Math.min(biggest, 7 * DAY) - DAY;
      jobs.push(this.history.ensure(s, base, from, now + AHEAD[base]));
    }
    await Promise.all(jobs);
    this.primePrices();
    this.syncFeeds(false);
    this.changed();
  }

  /** Last closed price of each symbol, for market orders before the first step. */
  private primePrices() {
    for (const s of this.symbols()) {
      const base = baseInterval(s, this.now);
      const bars = this.history.bars(s, base);
      const i = lowerBound(bars, this.now - intervalSeconds(base) + 1) - 1;
      if (i >= 0) this.ledger.lastPrice[s] = bars[i].close;
    }
  }

  // --- the clock ---------------------------------------------------------------
  /**
   * Moves the clock one step (skipping closed markets) and plays every bar
   * that closed on the way through the account. False when there's nothing
   * more to play.
   */
  async advance(): Promise<boolean> {
    if (this.busy || this.disposed) return true;
    this.busy = true;
    try {
      const step = this.stepSeconds();
      const now = this.now;
      const realNow = Date.now() / 1000;
      let target = Math.floor(now / step) * step + step;

      // Make sure the next bars are loaded.
      const syms = this.symbols();
      await Promise.all(
        syms.map((s) => {
          const base = baseInterval(s, now);
          const st = this.history.status(s, base);
          if (st.unsupported || st.hi >= Math.min(target + AHEAD[base] / 2, realNow)) return undefined;
          return this.history.ensure(s, base, Math.max(st.hi, now) - intervalSeconds(base), now + AHEAD[base]);
        }),
      );
      if (this.disposed) return false;

      // The next bar to close, across symbols; jump over market closures.
      let next = Infinity;
      for (const s of syms) {
        const base = baseInterval(s, now);
        const bs = intervalSeconds(base);
        const bars = this.history.bars(s, base);
        const i = lowerBound(bars, now - bs + 1);
        if (i < bars.length) next = Math.min(next, bars[i].time + bs);
      }
      if (next === Infinity) {
        const atPresent = syms.every((s) => this.history.status(s, baseInterval(s, now)).hi >= realNow - 2 * 3600);
        this.pause(atPresent ? "You've reached the present: there's no more data to replay." : "Couldn't load more bars.");
        return false;
      }
      if (next > target) target = Math.ceil(next / step) * step;

      // Play the bars that close by `target`, in time order across symbols.
      const due: { symbol: string; bar: Candle; end: number }[] = [];
      for (const s of syms) {
        const bs = intervalSeconds(baseInterval(s, now));
        const bars = this.history.bars(s, baseInterval(s, now));
        for (let i = lowerBound(bars, now - bs + 1); i < bars.length && bars[i].time + bs <= target; i++) {
          due.push({ symbol: s, bar: bars[i], end: bars[i].time + bs });
        }
      }
      due.sort((a, b) => a.bar.time - b.bar.time);
      const l = this.ledger;
      const wasStatus = l.status;
      for (const d of due) engine.processBar(l, this.rules, d.symbol, d.bar, d.end);
      engine.rollDay(l, this.rules, target);

      this.session = { ...this.session, now: target };
      this.syncFeeds(false);
      if (l.status !== wasStatus && l.status !== "active") this.pause();
      this.persist();
      this.changed();
      return true;
    } finally {
      this.busy = false;
    }
  }

  play() {
    if (this.state.playing || this.ledger.status === "failed") return;
    this.setState({ playing: true, message: null });
    const tick = async () => {
      if (!this.state.playing) return;
      const speed = this.session.speed;
      // Above 30 bars a second, play several per frame.
      const perTick = Math.max(1, Math.round(speed / 30));
      for (let i = 0; i < perTick && this.state.playing; i++) {
        if (!(await this.advance())) return;
      }
      if (this.state.playing) this.timer = setTimeout(tick, 1000 / Math.min(speed, 30));
    };
    void tick();
  }

  pause(message: string | null = null) {
    clearTimeout(this.timer);
    if (this.state.playing || message) this.setState({ playing: false, message });
    this.persist(true);
  }

  setSpeed(speed: number) {
    this.session = { ...this.session, speed };
    this.persist();
    this.changed();
  }

  setStep(step: Interval | null) {
    this.update({ step });
  }

  /**
   * Jumps forward to `t`. With nothing open, straight there; with open trades
   * or orders, plays through every bar on the way so stops and fills happen.
   */
  async jumpTo(t: number) {
    this.pause();
    if (t <= this.now) return;
    const l = this.ledger;
    if (!l.open.length && !l.orders.length) {
      const step = this.stepSeconds();
      this.session = { ...this.session, now: Math.min(Math.ceil(t / step) * step, Math.floor(Date.now() / 1000)) };
      engine.rollDay(l, this.rules, this.now);
      this.setState({ loading: true });
      await this.prepare();
      this.syncFeeds(true);
      this.setState({ loading: false });
      this.persist(true);
      return;
    }
    this.setState({ playing: true, message: null });
    while (this.state.playing && this.now < t) {
      if (!(await this.advance())) break;
    }
    this.setState({ playing: false });
  }

  // --- trading -----------------------------------------------------------------
  private mutate<T>(fn: (l: engine.Ledger) => T): T {
    const out = fn(this.ledger);
    this.session = { ...this.session, ledger: { ...this.ledger } };
    this.persist(true);
    this.changed();
    return out;
  }

  placeOrder(req: engine.OrderRequest) {
    return this.mutate((l) => {
      // A micro traded off its mini's chart starts at the mini's price.
      l.lastPrice[req.symbol] ??= l.lastPrice[dataSymbol(req.symbol)];
      const err = engine.placeOrder(l, this.rules, req, this.now);
      if (!err) engine.checkPass(l, this.rules, this.now);
      return err;
    });
  }
  cancelOrder(id: string) {
    this.mutate((l) => engine.cancelOrder(l, id));
  }
  cancelAllOrders() {
    this.mutate((l) => void (l.orders = []));
  }
  modifyOrder(id: string, patch: Parameters<typeof engine.modifyOrder>[2]) {
    this.mutate((l) => engine.modifyOrder(l, id, patch));
  }
  modifyTrade(id: string, patch: Parameters<typeof engine.modifyTrade>[2]) {
    this.mutate((l) => engine.modifyTrade(l, id, patch));
  }
  closeTrade(id: string, share = 1) {
    this.mutate((l) => {
      const t = l.open.find((x) => x.id === id);
      if (!t) return;
      const qty = share >= 1 ? t.qty : Math.max(stepOf(t.qty, share), 0);
      if (qty > 0) engine.closeTrade(l, id, l.lastPrice[t.symbol] ?? t.entry, this.now, "manual", qty);
      engine.checkPass(l, this.rules, this.now);
    });
  }
  closeAll() {
    this.mutate((l) => {
      engine.closeAll(l, this.now, "manual");
      engine.checkPass(l, this.rules, this.now);
    });
  }
  breakEven(id: string) {
    this.mutate((l) => engine.breakEven(l, id));
  }
  setNote(tradeId: string, note: string) {
    this.mutate((l) => {
      l.closed = l.closed.map((t) => (t.id === tradeId ? { ...t, note } : t));
      l.open = l.open.map((t) => (t.id === tradeId ? { ...t, note } : t));
    });
  }
  takePayout(amount: number) {
    return this.mutate((l) => engine.takePayout(l, this.rules, amount, this.now));
  }

  /** A passed evaluation becomes the funded account: same date and charts, a fresh funded balance. */
  goFunded() {
    const s = this.session;
    if (s.ledger.status !== "passed" || s.account.stage === "funded" || s.account.plan === "custom") return;
    this.pause();
    const passed = { ...s.ledger, orders: [], open: [...s.ledger.open], closed: [...s.ledger.closed] };
    engine.closeAll(passed, this.now, "end");
    const account = { ...s.account, stage: "funded" as const };
    const title = this.rules.title;
    this.rules = resolveRules(account);
    this.session = {
      ...s,
      account,
      name: s.name.includes("Evaluation") ? s.name.replace("Evaluation", "Funded") : `${s.name} · Funded`,
      evaluation: { title, passedAt: this.now, ledger: passed },
      ledger: { ...engine.newLedger(this.rules, this.now), lastPrice: { ...s.ledger.lastPrice } },
    };
    this.persist(true);
    this.changed();
  }

  /** Back to the session's start date with a fresh account. */
  async restart() {
    this.pause();
    const fresh = restartSession(this.session);
    this.session = { ...this.session, now: fresh.now, ledger: fresh.ledger };
    this.persist(true);
    this.setState({ loading: true, message: null });
    await this.prepare();
    this.syncFeeds(true);
    this.setState({ loading: false });
  }

  /** Starts (or, after dispose, restarts) the runner: loads the bars around the clock. */
  start() {
    this.disposed = false;
    this.loadedCells = this.session.layout.cells.map((c) => `${c.symbol}|${c.interval}`).join();
    void this.prepare();
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.timer);
    clearTimeout(this.saveTimer);
    if (this.state.playing) this.state = { ...this.state, playing: false };
    this.save(this.session);
  }
}

/** Part of a position, rounded down to whole contracts (at least 1). */
function stepOf(qty: number, share: number) {
  if (Number.isInteger(qty)) return Math.max(1, Math.floor(qty * share));
  return Math.round(qty * share * 1000) / 1000;
}
