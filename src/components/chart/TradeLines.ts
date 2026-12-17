import type { IChartApi, ISeriesApi, SeriesType } from "lightweight-charts";

/** A horizontal line for a trade or order: entry, stop, target or a pending order's price. */
export type TradeLine = {
  /** Unique per line, e.g. "t3:sl". */
  key: string;
  /** Trade or order id. */
  ref: string;
  kind: "entry" | "sl" | "tp" | "order";
  price: number;
  color: string;
  label: string;
  dashed?: boolean;
  draggable?: boolean;
  /** Show an ✕ button (close the trade / cancel the order / remove the stop or target). */
  closable?: boolean;
  /** Entry lines of trades without a stop/target: chips to drag one out. */
  addStop?: boolean;
  addTarget?: boolean;
};

export type TradeLineEvents = {
  /** A line was dragged to `price` (for add-chips, `kind` is the new line's kind). */
  onDrag: (line: TradeLine, kind: TradeLine["kind"], price: number) => void;
  onClose: (line: TradeLine) => void;
  /** Label text while dragging a line of `kind` to `price`. */
  preview: (line: TradeLine, kind: TradeLine["kind"], price: number) => string;
};

/**
 * Draws trade and order lines over a chart as HTML, so their labels can hold
 * buttons, and lets you drag stops, targets and pending orders. Lines follow
 * the price scale every frame.
 */
export class TradeLines {
  private root: HTMLDivElement;
  private nodes = new Map<string, { el: HTMLDivElement; text: HTMLSpanElement; line: TradeLine; sig?: string }>();
  private lines: TradeLine[] = [];
  private frame = 0;
  private dragging: { key: string; kind: TradeLine["kind"]; el: HTMLDivElement; price: number } | null = null;

  constructor(
    private chart: IChartApi,
    private series: () => ISeriesApi<SeriesType> | null,
    container: HTMLElement,
    private events: TradeLineEvents,
  ) {
    this.root = document.createElement("div");
    this.root.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:3";
    this.root.dataset.tradeLines = "1";
    container.appendChild(this.root);
    const loop = () => {
      this.position();
      this.frame = requestAnimationFrame(loop);
    };
    this.frame = requestAnimationFrame(loop);
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.root.remove();
  }

  setLines(lines: TradeLine[] = []) {
    this.lines = lines;
    const keep = new Set(lines.map((l) => l.key));
    for (const [key, n] of this.nodes) {
      if (!keep.has(key) && this.dragging?.key !== key) {
        n.el.remove();
        this.nodes.delete(key);
      }
    }
    for (const line of lines) {
      const n = this.nodes.get(line.key);
      if (n) {
        n.line = line;
        this.style(n.el, n.text, line, n);
      } else this.create(line);
    }
  }

  private paneWidth() {
    return this.chart.timeScale().width();
  }

  private create(line: TradeLine) {
    const el = document.createElement("div");
    el.style.cssText = "position:absolute;left:0;height:0;pointer-events:none";
    const rule = document.createElement("div");
    rule.dataset.part = "rule";
    rule.style.cssText = "position:absolute;left:0;right:0;top:0;border-top-width:1px";
    el.appendChild(rule);

    // A wider invisible strip to grab the line by.
    const grip = document.createElement("div");
    grip.dataset.part = "grip";
    grip.style.cssText = "position:absolute;left:0;right:0;top:-4px;height:9px;cursor:ns-resize";
    el.appendChild(grip);

    const chip = document.createElement("div");
    chip.style.cssText =
      "position:absolute;left:8px;top:-10px;height:20px;display:flex;align-items:center;gap:2px;font:600 11px/1 system-ui,sans-serif;color:#fff;border-radius:3px;pointer-events:auto;white-space:nowrap;box-shadow:0 1px 3px rgba(0,0,0,.4)";
    const text = document.createElement("span");
    text.style.cssText = "padding:0 6px;cursor:default";
    chip.appendChild(text);
    el.appendChild(chip);

    const n: { el: HTMLDivElement; text: HTMLSpanElement; line: TradeLine; sig?: string } = { el, text, line };
    this.nodes.set(line.key, n);
    this.root.appendChild(el);
    this.style(el, text, line, n);

    const startDrag = (e: MouseEvent, kind: TradeLine["kind"]) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      this.drag(n.line, kind, e);
    };
    grip.addEventListener("mousedown", (e) => n.line.draggable && startDrag(e, n.line.kind));
    text.addEventListener("mousedown", (e) => n.line.draggable && startDrag(e, n.line.kind));
    chip.addEventListener("mousedown", (e) => {
      const kind = (e.target as HTMLElement).dataset.add as TradeLine["kind"] | undefined;
      if (kind) startDrag(e, kind);
    });
    chip.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).dataset.close) {
        e.stopPropagation();
        this.events.onClose(n.line);
      }
    });
  }

  private style(el: HTMLDivElement, text: HTMLSpanElement, line: TradeLine, node: { sig?: string }) {
    const rule = el.querySelector<HTMLDivElement>("[data-part=rule]")!;
    const grip = el.querySelector<HTMLDivElement>("[data-part=grip]")!;
    const chip = text.parentElement as HTMLDivElement;
    rule.style.borderTopStyle = line.dashed ? "dashed" : "solid";
    rule.style.borderTopColor = line.color;
    grip.style.pointerEvents = line.draggable ? "auto" : "none";
    chip.style.background = line.color;
    text.style.cursor = line.draggable ? "ns-resize" : "default";
    if (this.dragging?.key !== line.key) text.textContent = line.label;
    // Buttons after the label: rebuilt only when they change, so a click in progress isn't lost.
    const sig = `${line.kind}|${!!line.addStop}|${!!line.addTarget}|${!!line.closable}`;
    if (node.sig === sig) return;
    node.sig = sig;
    chip.querySelectorAll("[data-btn]").forEach((b) => b.remove());
    const button = (label: string, title: string, data: Record<string, string>) => {
      const b = document.createElement("span");
      b.dataset.btn = "1";
      Object.assign(b.dataset, data);
      b.title = title;
      b.textContent = label;
      b.style.cssText = `padding:0 5px;height:100%;display:flex;align-items:center;border-left:1px solid rgba(255,255,255,.25);cursor:${data.add ? "ns-resize" : "pointer"}`;
      chip.appendChild(b);
    };
    if (line.addStop) button("SL", "Drag to set a stop loss", { add: "sl" });
    if (line.addTarget) button("TP", "Drag to set a take profit", { add: "tp" });
    if (line.closable) button("✕", line.kind === "entry" ? "Close the trade" : line.kind === "order" ? "Cancel the order" : "Remove", { close: "1" });
  }

  private position() {
    const s = this.series();
    if (!s) return;
    const width = this.paneWidth();
    for (const [key, n] of this.nodes) {
      const price = this.dragging?.key === key ? this.dragging.price : n.line.price;
      const y = s.priceToCoordinate(price);
      if (y === null) {
        n.el.style.display = "none";
        continue;
      }
      n.el.style.display = "";
      n.el.style.top = `${Math.round(y)}px`;
      n.el.style.width = `${width}px`;
    }
  }

  private drag(line: TradeLine, kind: TradeLine["kind"], e: MouseEvent) {
    const s = this.series();
    if (!s) return;
    const top = this.root.getBoundingClientRect().top;
    // Dragging out a new stop/target: a temporary line that follows the mouse.
    let n = this.nodes.get(line.key)!;
    let temp: TradeLine | null = null;
    if (kind !== line.kind) {
      temp = { ...line, key: `${line.key}:new`, kind, color: kind === "sl" ? "#ff453a" : "#30d158", dashed: true, closable: false, addStop: false, addTarget: false };
      this.create(temp);
      n = this.nodes.get(temp.key)!;
    }
    const key = temp ? temp.key : line.key;
    const price0 = s.coordinateToPrice(e.clientY - top) ?? line.price;
    this.dragging = { key, kind, el: n.el, price: Number(price0) };
    this.chart.applyOptions({ handleScroll: false, handleScale: false });
    document.body.style.cursor = "ns-resize";

    const move = (ev: MouseEvent) => {
      const p = s.coordinateToPrice(ev.clientY - top);
      if (p === null || !this.dragging) return;
      this.dragging.price = Number(p);
      n.text.textContent = this.events.preview(line, kind, Number(p));
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.style.cursor = "";
      this.chart.applyOptions({ handleScroll: true, handleScale: true });
      const d = this.dragging;
      this.dragging = null;
      if (temp) {
        n.el.remove();
        this.nodes.delete(temp.key);
      } else n.text.textContent = line.label;
      if (d) this.events.onDrag(line, kind, d.price);
    };
    move(e);
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  }
}
