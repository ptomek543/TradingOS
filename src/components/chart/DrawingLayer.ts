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
  pointsFor,
  type DrawStyle,
  type DrawTool,
  type Drawing,
  type Point,
} from "@/lib/drawings";
import type { Candle } from "@/lib/market/types";

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];
type XY = { x: number; y: number };
type Ctx = CanvasRenderingContext2D;

type Callbacks = {
  /** Drawings changed (added, moved, restyled, deleted): save them. */
  onCommit: (drawings: Drawing[]) => void;
  onSelect: (id: string | null) => void;
  /** A drawing was finished (or cancelled): go back to the cursor. */
  onToolDone: () => void;
};

type Drag =
  | { kind: "point"; id: string; index: number }
  | { kind: "move"; id: string; start: XY; origXY: XY[] };

const HIT = 6; // px tolerance for picking a drawing
const HANDLE = 5;
const FONT = "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif";
const DOWN_COLOR = "#f23645";

const newId = () => Math.random().toString(36).slice(2, 10);

/**
 * Drawing tools on the price pane: renders drawings as a series primitive
 * and handles mouse input (place, select, drag, delete). Points are stored as
 * bar time + price, so drawings survive timeframe changes.
 */
export class DrawingLayer implements ISeriesPrimitive<Time> {
  drawings: Drawing[] = [];
  selectedId: string | null = null;
  tool: DrawTool | null = null;
  toolStyle: DrawStyle | null = null;
  /** Keep the tool active after finishing a drawing. */
  stayInDrawingMode = false;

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

  private toXY(p: Point): XY | null {
    const l = this.timeToLogical(p.time);
    if (l === null || !this.series) return null;
    const x = this.chart.timeScale().logicalToCoordinate(l as Logical);
    const y = this.series.priceToCoordinate(p.price);
    return x === null || y === null ? null : { x, y };
  }

  private toPoint({ x, y }: XY): Point | null {
    const l = this.chart.timeScale().coordinateToLogical(x);
    const price = this.series?.coordinateToPrice(y);
    if (l === null || price == null) return null;
    const time = this.logicalToTime(Math.round(l));
    return time === null ? null : { time, price };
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
    if (e.button !== 0) return;
    const p = this.pos(e);
    if (!this.inPane(p)) return;

    if (this.tool && this.toolStyle) {
      e.stopPropagation();
      e.preventDefault();
      if (this.draft) {
        this.finishDraft(p);
        return;
      }
      const pt = this.toPoint(p);
      if (!pt) return;
      const one = pointsFor(this.tool) === 1;
      const d: Drawing = {
        id: newId(),
        tool: this.tool,
        points: one ? [pt] : [pt, { ...pt }],
        style: { ...this.toolStyle },
        text: this.tool === "text" ? "Text" : undefined,
      };
      if (one) {
        this.drawings = [...this.drawings, d];
        this.select(d.id);
        this.commit();
        this.toolFinished();
      } else {
        this.draft = d;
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
      this.drag = { kind: "point", id: hit.id, index: hit.handle };
    } else {
      const d = this.drawings.find((x) => x.id === hit.id)!;
      this.drag = { kind: "move", id: hit.id, start: p, origXY: this.xyOf(d) ?? [] };
    }
  }

  private onMove(e: MouseEvent) {
    const p = this.pos(e);
    if (this.draft) {
      const pt = this.toPoint(p);
      if (pt) this.draft.points[this.draft.points.length - 1] = pt;
      this.redraw();
      return;
    }
    if (this.drag) {
      const drag = this.drag;
      this.drawings = this.drawings.map((d) => {
        if (d.id !== drag.id) return d;
        if (drag.kind === "point") {
          const pt = this.toPoint(p);
          if (!pt) return d;
          const points = d.points.slice();
          points[drag.index] = pt;
          return { ...d, points };
        }
        const dx = p.x - drag.start.x;
        const dy = p.y - drag.start.y;
        const points = drag.origXY.map((o, i) => this.toPoint({ x: o.x + dx, y: o.y + dy }) ?? d.points[i]);
        return { ...d, points };
      });
      this.redraw();
      return;
    }
    if (!this.tool && this.inPane(p) && e.target instanceof Node && this.container.contains(e.target)) {
      const hit = this.pick(p);
      this.setCursor(hit ? (hit.handle !== undefined ? "pointer" : "move") : "");
    }
  }

  private onUp(e: MouseEvent) {
    if (this.draft && this.draftStart) {
      const p = this.pos(e);
      // Press-drag-release also places a drawing; a plain click waits for a second click.
      if (Math.hypot(p.x - this.draftStart.x, p.y - this.draftStart.y) > 5) this.finishDraft(p);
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

  private finishDraft(p: XY) {
    const d = this.draft;
    if (!d) return;
    const pt = this.toPoint(p);
    if (pt) d.points[d.points.length - 1] = pt;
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

  // --- Hit testing -----------------------------------------------------------
  private pick(p: XY): { id: string; handle?: number } | null {
    const sel = this.drawings.find((d) => d.id === this.selectedId);
    if (sel) {
      const xy = this.xyOf(sel);
      const i = xy?.findIndex((h) => Math.hypot(h.x - p.x, h.y - p.y) <= HANDLE + 3) ?? -1;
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
        return distToSegment(p, a, b) <= HIT;
      case "ray":
        return distToSegment(p, a, rayEnd(a, b, width)) <= HIT;
      case "hline":
        return Math.abs(p.y - a.y) <= HIT;
      case "rect":
      case "measure":
        return inBox(p, a, b, HIT);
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
      for (const d of this.drawings) this.drawOne(ctx, d, mediaSize.width, d.id === this.selectedId);
      if (this.draft) this.drawOne(ctx, this.draft, mediaSize.width, true);
    });
  }

  private fmt(price: number) {
    return this.series?.priceFormatter().format(price) ?? price.toFixed(2);
  }

  private drawOne(ctx: Ctx, d: Drawing, width: number, selected: boolean) {
    const xy = this.xyOf(d);
    if (!xy) return;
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
      case "ray":
        line(ctx, a, rayEnd(a, b, width));
        break;
      case "hline": {
        line(ctx, { x: 0, y: a.y }, { x: width, y: a.y });
        if (s.showLabels) label(ctx, this.fmt(d.points[0].price), width - 4, a.y, s.color, "right");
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
        arrow(ctx, { x: (a.x + b.x) / 2, y: a.y }, { x: (a.x + b.x) / 2, y: b.y });
        const bars = Math.round((this.timeToLogical(p2.time) ?? 0) - (this.timeToLogical(p1.time) ?? 0));
        const pct = p1.price ? (diff / p1.price) * 100 : 0;
        const text = `${diff >= 0 ? "+" : ""}${this.fmt(diff)} (${pct.toFixed(2)}%)  ·  ${bars} bars, ${duration(
          Math.abs(bars) * this.getBarSeconds(),
        )}`;
        const below = b.y >= a.y;
        label(ctx, text, (a.x + b.x) / 2, below ? Math.max(a.y, b.y) + 14 : Math.min(a.y, b.y) - 14, color, "center");
        break;
      }
    }

    if (selected && d.tool !== "text") {
      ctx.setLineDash([]);
      for (const h of xy) {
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

function arrow(ctx: Ctx, a: XY, b: XY) {
  line(ctx, a, b);
  const dir = Math.sign(b.y - a.y) || 1;
  ctx.beginPath();
  ctx.moveTo(b.x - 5, b.y - 6 * dir);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(b.x + 5, b.y - 6 * dir);
  ctx.stroke();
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
