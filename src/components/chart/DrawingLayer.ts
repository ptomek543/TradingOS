import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  Logical,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";
import {
  FIB_LEVELS,
  toolInfo,
  type DrawStyle,
  type DrawTool,
  type Drawing,
  type MagnetMode,
  type Point,
} from "@/lib/drawings";
import type { Candle } from "@/lib/market/types";

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];
type XY = { x: number; y: number };
type Ctx = CanvasRenderingContext2D;
type Size = { width: number; height: number };

type Callbacks = {
  /** Drawings changed (added, moved, restyled, deleted): save them. */
  onCommit: (drawings: Drawing[]) => void;
  onSelect: (id: string | null) => void;
  /** A drawing was finished (or cancelled): go back to the cursor. */
  onToolDone: () => void;
};

type Drag =
  | { kind: "handle"; id: string; index: number }
  | { kind: "move"; id: string; start: XY; origXY: XY[] };

const HIT = 6; // px tolerance for picking a drawing
const HANDLE = 5;
const MAGNET_PX = 25; // weak magnet snaps within this distance
const FONT = "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif";
const DOWN_COLOR = "#f23645";
const ENTRY_COLOR = "#787b86";

const newId = () => Math.random().toString(36).slice(2, 10);
const isPosition = (t: DrawTool) => t === "long" || t === "short";

/**
 * Drawing tools on the price pane: renders drawings as a series primitive
 * and handles mouse input (place, select, drag, delete). Points are stored as
 * bar time + price, so drawings survive timeframe changes.
 */
/** Line tools that Shift straightens (flat or upright). */
const STRAIGHT = new Set<DrawTool>(["trendline", "ray", "arrow", "channel", "fib", "measure"]);

export class DrawingLayer implements ISeriesPrimitive<Time> {
  drawings: Drawing[] = [];
  selectedId: string | null = null;
  tool: DrawTool | null = null;
  toolStyle: DrawStyle | null = null;
  /** Keep the tool active after finishing a drawing. */
  stayInDrawingMode = false;
  /** Snap points to the nearest open/high/low/close while drawing. */
  magnet: MagnetMode = "off";
  /** While false (e.g. picking a replay start), mouse input is left to the chart. */
  enabled = true;

  private series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate?: () => void;
  private readonly views: IPrimitivePaneView[];
  private draft: Drawing | null = null;
  private draftStart: XY | null = null;
  private drag: Drag | null = null;
  private textWidths = new Map<string, number>();
  private readonly cleanup: () => void;

  constructor(
    private chart: IChartApi,
    private container: HTMLElement,
    private getData: () => Candle[],
    private getBarSeconds: () => number,
    private cb: Callbacks,
  ) {
    const renderer: IPrimitivePaneRenderer = { draw: (t) => this.draw(t) };
    this.views = [{ zOrder: () => "top", renderer: () => renderer }];

    const down = (e: MouseEvent) => this.onDown(e);
    const move = (e: MouseEvent) => this.onMove(e);
    const up = (e: MouseEvent) => this.onUp(e);
    const key = (e: KeyboardEvent) => this.onKey(e);
    container.addEventListener("mousedown", down, true);
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    window.addEventListener("keydown", key);
    this.cleanup = () => {
      container.removeEventListener("mousedown", down, true);
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      window.removeEventListener("keydown", key);
    };
  }

  destroy() {
    this.cleanup();
  }

  // --- ISeriesPrimitive ------------------------------------------------------
  attached({ series, requestUpdate }: SeriesAttachedParameter<Time>) {
    this.series = series;
    this.requestUpdate = requestUpdate;
  }
  detached() {
    this.series = null;
    this.requestUpdate = undefined;
  }
  paneViews() {
    return this.views;
  }

  // --- Public API ------------------------------------------------------------
  setDrawings(drawings: Drawing[]) {
    if (this.drag) return; // a drag in progress owns the state until mouseup
    this.drawings = drawings;
    if (this.selectedId && !drawings.some((d) => d.id === this.selectedId)) this.select(null);
    this.redraw();
  }

  setTool(tool: DrawTool | null, style: DrawStyle | null) {
    this.tool = tool;
    this.toolStyle = style;
    this.draft = null;
    if (tool) this.select(null);
    this.setCursor(tool ? "crosshair" : "");
    this.redraw();
  }

  updateDrawing(id: string, patch: Partial<Drawing>) {
    this.drawings = this.drawings.map((d) => (d.id === id ? { ...d, ...patch } : d));
    this.commit();
  }

  deleteDrawing(id: string) {
    this.drawings = this.drawings.filter((d) => d.id !== id);
    if (this.selectedId === id) this.select(null);
    this.commit();
  }

  redraw() {
    this.requestUpdate?.();
  }

  // --- Coordinates -----------------------------------------------------------
  private timeToLogical(t: number): number | null {
    const d = this.getData();
    const n = d.length;
    if (!n) return null;
    const iv = this.getBarSeconds();
    if (t <= d[0].time) return (t - d[0].time) / iv;
    if (t >= d[n - 1].time) return n - 1 + (t - d[n - 1].time) / iv;
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (d[mid].time <= t) lo = mid;
      else hi = mid;
    }
    return lo + (t - d[lo].time) / (d[hi].time - d[lo].time);
  }

  private logicalToTime(l: number): number | null {
    const d = this.getData();
    const n = d.length;
    if (!n) return null;
    const iv = this.getBarSeconds();
    if (l < 0) return d[0].time + l * iv;
    if (l > n - 1) return d[n - 1].time + (l - (n - 1)) * iv;
    return d[l].time;
  }

  private xOf(time: number): number | null {
    const l = this.timeToLogical(time);
    return l === null ? null : this.chart.timeScale().logicalToCoordinate(l as Logical);
  }

  private toXY(p: Point): XY | null {
    const x = this.xOf(p.time);
    const y = this.series?.priceToCoordinate(p.price) ?? null;
    return x === null || y === null ? null : { x, y };
  }

  /** Chart point under `xy`; with `snap`, the magnet may pull it to a bar's OHLC. */
  private toPoint({ x, y }: XY, snap = false): Point | null {
    const l = this.chart.timeScale().coordinateToLogical(x);
    const price = this.series?.coordinateToPrice(y);
    if (l === null || price == null) return null;
    const idx = Math.round(l);
    const time = this.logicalToTime(idx);
    if (time === null) return null;
    if (snap && this.magnet !== "off" && this.series) {
      const bar = this.getData()[idx];
      if (bar) {
        let best: { price: number; dist: number } | null = null;
        for (const p of [bar.open, bar.high, bar.low, bar.close]) {
          const py = this.series.priceToCoordinate(p);
          if (py === null) continue;
          const dist = Math.abs(py - y);
          if (!best || dist < best.dist) best = { price: p, dist };
        }
        if (best && (this.magnet === "strong" || best.dist <= MAGNET_PX)) return { time, price: best.price };
      }
    }
    return { time, price };
  }

  private xyOf(d: Drawing): XY[] | null {
    const out: XY[] = [];
    for (const p of d.points) {
      const xy = this.toXY(p);
      if (!xy) return null;
      out.push(xy);
    }
    return out;
  }

  /** Second line of a parallel channel: the base line shifted to pass through point 3. */
  private channelOffset(d: Drawing): number {
    const [a, b, c] = d.points;
    if (!c) return 0;
    const la = this.timeToLogical(a.time) ?? 0;
    const lb = this.timeToLogical(b.time) ?? 0;
    const lc = this.timeToLogical(c.time) ?? 0;
    const base = lb === la ? a.price : a.price + ((b.price - a.price) * (lc - la)) / (lb - la);
    return c.price - base;
  }

  /** Where a drawing's drag handles are. */
  private handlesOf(d: Drawing): XY[] | null {
    const xy = this.xyOf(d);
    if (!xy) return null;
    if (d.tool === "channel" && xy.length === 3) {
      const off = this.channelOffset(d);
      const a2 = this.toXY({ time: d.points[0].time, price: d.points[0].price + off });
      const b2 = this.toXY({ time: d.points[1].time, price: d.points[1].price + off });
      if (!a2 || !b2) return xy;
      return [xy[0], xy[1], { x: (a2.x + b2.x) / 2, y: (a2.y + b2.y) / 2 }];
    }
    if (isPosition(d.tool)) {
      const [e, t, s] = xy;
      // Entry, target and stop on the left edge; width on the right.
      return [e, { x: e.x, y: t.y }, { x: e.x, y: s.y }, { x: t.x, y: e.y }];
    }
    return xy;
  }

  /** Dragging handle `index` of `d` to `pt`. */
  private applyHandle(d: Drawing, index: number, pt: Point): Drawing {
    const points = d.points.map((p) => ({ ...p }));
    if (isPosition(d.tool)) {
      if (index === 0) {
        points[0] = pt;
        if (pt.time >= points[1].time) return d;
      } else if (index === 1) points[1].price = pt.price;
      else if (index === 2) points[2].price = pt.price;
      else {
        if (pt.time <= points[0].time) return d;
        points[1].time = points[2].time = pt.time;
      }
      return { ...d, points };
    }
    points[index] = pt;
    return { ...d, points };
  }

  // --- Mouse -----------------------------------------------------------------
  private pos(e: MouseEvent): XY {
    const r = this.container.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private inPane({ x, y }: XY) {
    const size = this.chart.paneSize(0);
    return x >= 0 && y >= 0 && x <= size.width && y <= size.height;
  }

  private onDown(e: MouseEvent) {
    if (e.button !== 0 || !this.enabled) return;
    const p = this.pos(e);
    if (!this.inPane(p)) return;

    if (this.tool && this.toolStyle) {
      e.stopPropagation();
      e.preventDefault();
      if (this.draft) {
        this.placeNext(p, e.shiftKey);
        return;
      }
      const pt = this.toPoint(p, true);
      if (!pt) return;
      const tool = this.tool;
      if (toolInfo(tool).clicks === 1) {
        const d: Drawing = {
          id: newId(),
          tool,
          points: isPosition(tool) ? this.positionPoints(tool, pt, p) : [pt],
          style: { ...this.toolStyle },
          text: tool === "text" ? "Text" : undefined,
        };
        this.drawings = [...this.drawings, d];
        this.select(d.id);
        this.commit();
        this.toolFinished();
      } else {
        this.draft = { id: newId(), tool, points: [pt, { ...pt }], style: { ...this.toolStyle } };
        this.draftStart = p;
        this.redraw();
      }
      return;
    }

    const hit = this.pick(p);
    if (!hit) {
      if (this.selectedId) this.select(null);
      return; // let the chart pan
    }
    e.stopPropagation();
    e.preventDefault();
    this.select(hit.id);
    if (hit.handle !== undefined) {
      this.drag = { kind: "handle", id: hit.id, index: hit.handle };
    } else {
      const d = this.drawings.find((x) => x.id === hit.id)!;
      this.drag = { kind: "move", id: hit.id, start: p, origXY: this.xyOf(d) ?? [] };
    }
  }

  /** A new Long/Short position: a 1:2 risk/reward box about 25 bars wide. */
  private positionPoints(tool: DrawTool, entry: Point, at: XY): Point[] {
    const below = this.series?.coordinateToPrice(at.y + 40);
    const risk = below == null ? entry.price * 0.005 : Math.abs(entry.price - below);
    const l = this.timeToLogical(entry.time) ?? 0;
    const end = this.logicalToTime(Math.round(l) + 25) ?? entry.time + 25 * this.getBarSeconds();
    const dir = tool === "long" ? 1 : -1;
    return [entry, { time: end, price: entry.price + dir * 2 * risk }, { time: end, price: entry.price - dir * risk }];
  }

  private onMove(e: MouseEvent) {
    const p = this.pos(e);
    if (this.draft) {
      let pt = this.toPoint(p, true);
      const n = this.draft.points.length;
      if (pt && e.shiftKey && STRAIGHT.has(this.draft.tool) && n === 2) pt = this.straighten(pt, this.draft.points[n - 2], p);
      if (pt) this.draft.points[n - 1] = pt;
      this.redraw();
      return;
    }
    if (this.drag) {
      const drag = this.drag;
      this.drawings = this.drawings.map((d) => {
        if (d.id !== drag.id) return d;
        if (drag.kind === "handle") {
          let pt = this.toPoint(p, true);
          if (pt && e.shiftKey && STRAIGHT.has(d.tool) && drag.index < 2) pt = this.straighten(pt, d.points[1 - drag.index], p);
          return pt ? this.applyHandle(d, drag.index, pt) : d;
        }
        const dx = p.x - drag.start.x;
        const dy = p.y - drag.start.y;
        const points = drag.origXY.map((o, i) => this.toPoint({ x: o.x + dx, y: o.y + dy }) ?? d.points[i]);
        return { ...d, points };
      });
      this.redraw();
      return;
    }
    if (!this.tool && this.enabled && this.inPane(p) && e.target instanceof Node && this.container.contains(e.target)) {
      const hit = this.pick(p);
      this.setCursor(hit ? (hit.handle !== undefined ? "pointer" : "move") : "");
    }
  }

  private onUp(e: MouseEvent) {
    if (this.draft && this.draftStart) {
      const p = this.pos(e);
      // Press-drag-release places the first segment; a plain click waits for the next click.
      if (this.draft.points.length === 2 && Math.hypot(p.x - this.draftStart.x, p.y - this.draftStart.y) > 5) {
        this.placeNext(p, e.shiftKey);
      }
      return;
    }
    if (this.drag) {
      this.drag = null;
      this.commit();
    }
  }

  private onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) {
      return;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && this.selectedId) {
      e.preventDefault();
      this.deleteDrawing(this.selectedId);
    } else if (e.key === "Escape") {
      if (this.draft) {
        this.draft = null;
        this.redraw();
      } else if (this.tool) {
        this.cb.onToolDone();
      } else if (this.selectedId) {
        this.select(null);
      }
    }
  }

  /** Fixes the point under the mouse; finishes once the tool has all its points. */
  private placeNext(p: XY, shift = false) {
    const d = this.draft;
    if (!d) return;
    let pt = this.toPoint(p, true);
    const n = d.points.length;
    if (pt && shift && STRAIGHT.has(d.tool) && n === 2) pt = this.straighten(pt, d.points[0], p);
    if (pt) d.points[d.points.length - 1] = pt;
    if (d.points.length < toolInfo(d.tool).clicks) {
      d.points.push({ ...d.points[d.points.length - 1] });
      this.draftStart = null;
      this.redraw();
      return;
    }
    this.draft = null;
    this.draftStart = null;
    this.drawings = [...this.drawings, d];
    if (d.tool !== "measure") this.select(d.id);
    this.commit();
    this.toolFinished();
  }

  private toolFinished() {
    if (!this.stayInDrawingMode) this.cb.onToolDone();
  }

  private select(id: string | null) {
    if (this.selectedId === id) return;
    this.selectedId = id;
    this.cb.onSelect(id);
    this.redraw();
  }

  private commit() {
    this.redraw();
    this.cb.onCommit(this.drawings);
  }

  private setCursor(c: string) {
    this.container.style.cursor = c;
    const pane = this.chart.panes()[0]?.getHTMLElement();
    pane?.querySelectorAll("canvas").forEach((el) => (el.style.cursor = c));
  }

  /** Selects a drawing (a new chart picking up the previous one's selection). */
  selectDrawing(id: string | null) {
    this.select(id && this.drawings.some((d) => d.id === id) ? id : null);
  }

  /** The drawing under a mouse event, if any. */
  drawingAt(e: MouseEvent): Drawing | null {
    const p = this.pos(e);
    if (!this.inPane(p)) return null;
    const hit = this.pick(p);
    return hit ? (this.drawings.find((d) => d.id === hit.id) ?? null) : null;
  }

  /** With Shift held: the point lined up with `anchor`, flat (same price) or upright (same time), whichever is nearer. */
  private straighten(pt: Point, anchor: Point, at: XY): Point {
    const a = this.toXY(anchor);
    if (!a) return pt;
    return Math.abs(at.x - a.x) >= Math.abs(at.y - a.y) ? { ...pt, price: anchor.price } : { ...pt, time: anchor.time };
  }

  // --- Hit testing -----------------------------------------------------------
  private pick(p: XY): { id: string; handle?: number } | null {
    const sel = this.drawings.find((d) => d.id === this.selectedId);
    if (sel) {
      const hs = this.handlesOf(sel);
      const i = hs?.findIndex((h) => Math.hypot(h.x - p.x, h.y - p.y) <= HANDLE + 3) ?? -1;
      if (i >= 0) return { id: sel.id, handle: i };
    }
    for (let i = this.drawings.length - 1; i >= 0; i--) {
      const d = this.drawings[i];
      if (this.hitsDrawing(d, p)) return { id: d.id };
    }
    return null;
  }

  private hitsDrawing(d: Drawing, p: XY): boolean {
    const xy = this.xyOf(d);
    if (!xy) return false;
    const [a, b] = xy;
    const width = this.chart.paneSize(0).width;
    switch (d.tool) {
      case "trendline":
      case "arrow":
        return distToSegment(p, a, b) <= HIT;
      case "ray":
        return distToSegment(p, a, rayEnd(a, b, width)) <= HIT;
      case "hline":
        return Math.abs(p.y - a.y) <= HIT;
      case "hray":
        return Math.abs(p.y - a.y) <= HIT && p.x >= a.x - HIT;
      case "vline":
        return Math.abs(p.x - a.x) <= HIT;
      case "channel": {
        if (distToSegment(p, a, b) <= HIT) return true;
        const off = this.channelOffset(d);
        const a2 = this.toXY({ time: d.points[0].time, price: d.points[0].price + off });
        const b2 = this.toXY({ time: d.points[1].time, price: d.points[1].price + off });
        if (!a2 || !b2) return false;
        return distToSegment(p, a2, b2) <= HIT || inQuad(p, [a, b, b2, a2]);
      }
      case "rect":
      case "measure":
        return inBox(p, a, b, HIT);
      case "long":
      case "short": {
        const [e, t, s] = xy;
        return p.x >= e.x - HIT && p.x <= t.x + HIT && p.y >= Math.min(t.y, s.y) - HIT && p.y <= Math.max(t.y, s.y) + HIT;
      }
      case "fib": {
        const [x0, x1] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
        if (p.x < x0 - HIT || p.x > x1 + HIT) return false;
        if (distToSegment(p, a, b) <= HIT) return true;
        return FIB_LEVELS.some((lv) => Math.abs(p.y - (b.y + (a.y - b.y) * lv)) <= HIT);
      }
      case "text": {
        const w = this.textWidths.get(d.id) ?? 40;
        const h = d.style.fontSize;
        return p.x >= a.x - 3 && p.x <= a.x + w + 3 && p.y >= a.y - h / 2 - 3 && p.y <= a.y + h / 2 + 3;
      }
    }
  }

  // --- Rendering -------------------------------------------------------------
  private draw(target: Target) {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      for (const d of this.drawings) this.drawOne(ctx, d, mediaSize, d.id === this.selectedId);
      if (this.draft) this.drawOne(ctx, this.draft, mediaSize, true);
    });
  }

  private fmt(price: number) {
    return this.series?.priceFormatter().format(price) ?? price.toFixed(2);
  }

  private drawOne(ctx: Ctx, d: Drawing, size: Size, selected: boolean) {
    const xy = this.xyOf(d);
    if (!xy) return;
    const { width, height } = size;
    const s = d.style;
    const [a, b] = xy;
    ctx.save();
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.lineCap = s.lineStyle === "dotted" ? "round" : "butt";
    ctx.setLineDash(dash(s));

    switch (d.tool) {
      case "trendline":
        line(ctx, a, b);
        break;
      case "arrow":
        line(ctx, a, b);
        arrowHead(ctx, a, b, 6 + s.width * 2);
        break;
      case "ray":
        line(ctx, a, rayEnd(a, b, width));
        break;
      case "hline":
        line(ctx, { x: 0, y: a.y }, { x: width, y: a.y });
        if (s.showLabels) label(ctx, this.fmt(d.points[0].price), width - 4, a.y, s.color, "right");
        break;
      case "hray":
        line(ctx, a, { x: width, y: a.y });
        if (s.showLabels) label(ctx, this.fmt(d.points[0].price), width - 4, a.y, s.color, "right");
        break;
      case "vline":
        line(ctx, { x: a.x, y: 0 }, { x: a.x, y: height });
        break;
      case "channel": {
        line(ctx, a, b);
        if (xy.length < 3) break;
        const off = this.channelOffset(d);
        const a2 = this.toXY({ time: d.points[0].time, price: d.points[0].price + off });
        const b2 = this.toXY({ time: d.points[1].time, price: d.points[1].price + off });
        if (!a2 || !b2) break;
        line(ctx, a2, b2);
        ctx.globalAlpha = s.fillOpacity;
        ctx.fillStyle = s.fillColor;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(b2.x, b2.y);
        ctx.lineTo(a2.x, a2.y);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1;
        line(ctx, { x: (a.x + a2.x) / 2, y: (a.y + a2.y) / 2 }, { x: (b.x + b2.x) / 2, y: (b.y + b2.y) / 2 });
        break;
      }
      case "rect": {
        const [x, y, w, h] = box(a, b);
        ctx.globalAlpha = s.fillOpacity;
        ctx.fillStyle = s.fillColor;
        ctx.fillRect(x, y, w, h);
        ctx.globalAlpha = 1;
        ctx.strokeRect(x, y, w, h);
        break;
      }
      case "long":
      case "short":
        this.drawPosition(ctx, d, xy);
        break;
      case "fib": {
        const [x0, x1] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
        const [p1, p2] = d.points;
        const ys = FIB_LEVELS.map((lv) => b.y + (a.y - b.y) * lv);
        ctx.globalAlpha = s.fillOpacity;
        ctx.fillStyle = s.fillColor;
        for (let i = 0; i < ys.length - 1; i++) ctx.fillRect(x0, ys[i], x1 - x0, ys[i + 1] - ys[i]);
        ctx.globalAlpha = 1;
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1;
        line(ctx, a, b);
        ctx.restore();
        FIB_LEVELS.forEach((lv, i) => {
          line(ctx, { x: x0, y: ys[i] }, { x: x1, y: ys[i] });
          if (s.showLabels) {
            const price = p2.price + (p1.price - p2.price) * lv;
            ctx.font = `11px ${FONT}`;
            ctx.fillStyle = s.color;
            ctx.textBaseline = "bottom";
            ctx.textAlign = "left";
            ctx.fillText(`${lv} (${this.fmt(price)})`, x0 + 4, ys[i] - 2);
          }
        });
        break;
      }
      case "text": {
        ctx.font = `${s.fontSize}px ${FONT}`;
        ctx.fillStyle = s.color;
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";
        const text = d.text || "Text";
        ctx.fillText(text, a.x, a.y);
        const w = ctx.measureText(text).width;
        this.textWidths.set(d.id, w);
        if (selected) {
          ctx.setLineDash([3, 3]);
          ctx.lineWidth = 1;
          ctx.strokeRect(a.x - 3, a.y - s.fontSize / 2 - 3, w + 6, s.fontSize + 6);
        }
        break;
      }
      case "measure": {
        const [p1, p2] = d.points;
        const diff = p2.price - p1.price;
        const color = diff >= 0 ? s.color : DOWN_COLOR;
        const [x, y, w, h] = box(a, b);
        ctx.globalAlpha = s.fillOpacity;
        ctx.fillStyle = color;
        ctx.fillRect(x, y, w, h);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = color;
        ctx.setLineDash([]);
        ctx.lineWidth = 1;
        const mid = (a.x + b.x) / 2;
        line(ctx, { x: mid, y: a.y }, { x: mid, y: b.y });
        arrowHead(ctx, { x: mid, y: a.y }, { x: mid, y: b.y }, 6);
        const bars = Math.round((this.timeToLogical(p2.time) ?? 0) - (this.timeToLogical(p1.time) ?? 0));
        const pct = p1.price ? (diff / p1.price) * 100 : 0;
        const text = `${diff >= 0 ? "+" : ""}${this.fmt(diff)} (${pct.toFixed(2)}%)  ·  ${bars} bars, ${duration(
          Math.abs(bars) * this.getBarSeconds(),
        )}`;
        const below = b.y >= a.y;
        label(ctx, text, mid, below ? Math.max(a.y, b.y) + 14 : Math.min(a.y, b.y) - 14, color, "center");
        break;
      }
    }

    if (selected && d.tool !== "text") {
      ctx.setLineDash([]);
      for (const h of this.handlesOf(d) ?? []) {
        ctx.beginPath();
        ctx.arc(h.x, h.y, HANDLE, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = s.color;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** TradingView-style Long/Short position: profit and stop zones with targets and R:R. */
  private drawPosition(ctx: Ctx, d: Drawing, xy: XY[]) {
    const s = d.style;
    const [e, t, st] = xy;
    const [entry, target, stop] = d.points;
    const x0 = e.x;
    const w = t.x - e.x;
    ctx.setLineDash([]);
    ctx.globalAlpha = s.fillOpacity;
    ctx.fillStyle = s.color;
    ctx.fillRect(x0, Math.min(e.y, t.y), w, Math.abs(t.y - e.y));
    ctx.fillStyle = s.fillColor;
    ctx.fillRect(x0, Math.min(e.y, st.y), w, Math.abs(st.y - e.y));
    ctx.globalAlpha = 1;
    ctx.strokeStyle = ENTRY_COLOR;
    ctx.lineWidth = 1;
    line(ctx, { x: x0, y: e.y }, { x: x0 + w, y: e.y });

    const pct = (p: number) => (entry.price ? ((p - entry.price) / entry.price) * 100 : 0);
    const reward = Math.abs(target.price - entry.price);
    const risk = Math.abs(stop.price - entry.price);
    const cx = x0 + w / 2;
    const tUp = t.y < e.y;
    label(
      ctx,
      `Target: ${this.fmt(target.price)} (${pct(target.price).toFixed(2)}%) ${this.fmt(reward)}`,
      cx,
      tUp ? t.y - 12 : t.y + 12,
      s.color,
      "center",
    );
    label(
      ctx,
      `Stop: ${this.fmt(stop.price)} (${pct(stop.price).toFixed(2)}%) ${this.fmt(risk)}`,
      cx,
      tUp ? st.y + 12 : st.y - 12,
      s.fillColor,
      "center",
    );
    label(ctx, `Risk/Reward Ratio: ${risk ? (reward / risk).toFixed(2) : "∞"}`, cx, e.y, ENTRY_COLOR, "center");
  }
}

// --- Geometry & drawing helpers ------------------------------------------------
function dash(s: DrawStyle): number[] {
  if (s.lineStyle === "dashed") return [6 + s.width * 2, 4 + s.width];
  if (s.lineStyle === "dotted") return [0.1, 3 + s.width * 1.5];
  return [];
}

function line(ctx: Ctx, a: XY, b: XY) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

/** Arrowhead at `b`, pointing away from `a`. */
function arrowHead(ctx: Ctx, a: XY, b: XY, size: number) {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  ctx.save();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(b.x - size * Math.cos(ang - 0.45), b.y - size * Math.sin(ang - 0.45));
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(b.x - size * Math.cos(ang + 0.45), b.y - size * Math.sin(ang + 0.45));
  ctx.stroke();
  ctx.restore();
}

function label(ctx: Ctx, text: string, x: number, y: number, bg: string, align: "right" | "center") {
  ctx.save();
  ctx.setLineDash([]);
  ctx.font = `11px ${FONT}`;
  const w = ctx.measureText(text).width + 10;
  const left = align === "right" ? x - w : x - w / 2;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(left, y - 9, w, 18, 3);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(text, left + 5, y);
  ctx.restore();
}

function box(a: XY, b: XY): [number, number, number, number] {
  return [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)];
}

function inBox(p: XY, a: XY, b: XY, tol: number) {
  return (
    p.x >= Math.min(a.x, b.x) - tol &&
    p.x <= Math.max(a.x, b.x) + tol &&
    p.y >= Math.min(a.y, b.y) - tol &&
    p.y <= Math.max(a.y, b.y) + tol
  );
}

/** Point inside a convex quadrilateral (vertices in order). */
function inQuad(p: XY, q: XY[]) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (cross === 0) continue;
    if (sign === 0) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
  }
  return true;
}

function rayEnd(a: XY, b: XY, width: number): XY {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) < 1e-6) return { x: a.x, y: dy >= 0 ? 1e5 : -1e5 };
  const k = ((dx > 0 ? width : 0) - a.x) / dx;
  return k > 1 ? { x: a.x + dx * k, y: a.y + dy * k } : b;
}

function distToSegment(p: XY, a: XY, b: XY) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function duration(sec: number) {
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.round(sec / 60)}m`;
  if (sec < 86400) return `${(sec / 3600).toFixed(1).replace(/\.0$/, "")}h`;
  return `${(sec / 86400).toFixed(1).replace(/\.0$/, "")}d`;
}
