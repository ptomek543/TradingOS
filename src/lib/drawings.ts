export type DrawTool =
  | "trendline"
  | "ray"
  | "hray"
  | "hline"
  | "vline"
  | "arrow"
  | "channel"
  | "fib"
  | "rect"
  | "text"
  | "measure"
  | "long"
  | "short";

export type LineStyleName = "solid" | "dashed" | "dotted";

export type DrawStyle = {
  /** Line color; the profit zone for Long/Short position. */
  color: string;
  width: 1 | 2 | 3 | 4;
  lineStyle: LineStyleName;
  /** Rectangle / fib / channel fill; the stop zone for Long/Short position. */
  fillColor: string;
  fillOpacity: number;
  /** Text tool. */
  fontSize: number;
  /** Show the price label (horizontal line/ray) or level prices (fib). */
  showLabels: boolean;
};

/** A point on the chart: a bar time (unix seconds) and a price. */
export type Point = { time: number; price: number };

export type Drawing = {
  id: string;
  tool: DrawTool;
  points: Point[];
  style: DrawStyle;
  text?: string;
};

export type ToolInfo = {
  id: DrawTool;
  label: string;
  icon: string;
  /** Clicks needed to place it. */
  clicks: 1 | 2 | 3;
  hint?: string;
};

export const TOOLS: ToolInfo[] = [
  { id: "trendline", label: "Trend line", icon: "╱", clicks: 2 },
  { id: "ray", label: "Ray", icon: "↗", clicks: 2 },
  { id: "hray", label: "Horizontal ray", icon: "⟶", clicks: 1 },
  { id: "hline", label: "Horizontal line", icon: "─", clicks: 1 },
  { id: "vline", label: "Vertical line", icon: "│", clicks: 1 },
  { id: "arrow", label: "Arrow", icon: "➚", clicks: 2 },
  { id: "channel", label: "Parallel channel", icon: "⫽", clicks: 3, hint: "click the two ends, then the width" },
  { id: "fib", label: "Fib retracement", icon: "≡", clicks: 2 },
  { id: "rect", label: "Rectangle", icon: "▭", clicks: 2 },
  { id: "text", label: "Text", icon: "T", clicks: 1 },
  { id: "long", label: "Long position", icon: "⬆", clicks: 1, hint: "click at the entry; drag the edges to set target and stop" },
  { id: "short", label: "Short position", icon: "⬇", clicks: 1, hint: "click at the entry; drag the edges to set target and stop" },
  { id: "measure", label: "Measure", icon: "⇕", clicks: 2 },
];

/** Left toolbar groups; a group with several tools opens a flyout, like TradingView's. */
export const TOOL_GROUPS: { id: string; label: string; tools: DrawTool[] }[] = [
  { id: "lines", label: "Lines", tools: ["trendline", "ray", "hray", "hline", "vline", "arrow", "channel"] },
  { id: "fib", label: "Fibonacci", tools: ["fib"] },
  { id: "shapes", label: "Shapes", tools: ["rect"] },
  { id: "text", label: "Text", tools: ["text"] },
  { id: "position", label: "Long / Short position", tools: ["long", "short"] },
  { id: "measure", label: "Measure", tools: ["measure"] },
];

export const toolInfo = (tool: DrawTool) => TOOLS.find((t) => t.id === tool)!;

/** Tools an alert can follow (crossing the line). */
export const ALERTABLE: DrawTool[] = ["hline", "hray", "trendline", "ray"];

const base: DrawStyle = {
  color: "#2962ff",
  width: 2,
  lineStyle: "solid",
  fillColor: "#2962ff",
  fillOpacity: 0.15,
  fontSize: 14,
  showLabels: true,
};

export const DEFAULT_TOOL_STYLES: Record<DrawTool, DrawStyle> = {
  trendline: { ...base },
  ray: { ...base },
  hray: { ...base, color: "#f7a600", width: 1 },
  hline: { ...base, color: "#f7a600", width: 1 },
  vline: { ...base, width: 1 },
  arrow: { ...base },
  channel: { ...base, width: 1, fillOpacity: 0.1 },
  fib: { ...base, color: "#787b86", width: 1, fillOpacity: 0.06 },
  rect: { ...base, color: "#9c27b0", width: 1, fillColor: "#9c27b0", fillOpacity: 0.2 },
  text: { ...base, color: "#d1d4dc" },
  measure: { ...base, color: "#2962ff", width: 1, fillOpacity: 0.2 },
  long: { ...base, color: "#089981", fillColor: "#f23645", width: 1, fillOpacity: 0.2 },
  short: { ...base, color: "#089981", fillColor: "#f23645", width: 1, fillOpacity: 0.2 },
};

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

export type MagnetMode = "off" | "weak" | "strong";

/**
 * Price of a line drawing at `time` (trend line and ray extend linearly;
 * horizontal ones are flat). Used for alerts on drawings.
 */
export function linePriceAt(d: Drawing, time: number): number | null {
  const [a, b] = d.points;
  if (!a) return null;
  if (d.tool === "hline" || d.tool === "hray") return a.price;
  if (!b || b.time === a.time) return null;
  const [t0, t1] = [Math.min(a.time, b.time), Math.max(a.time, b.time)];
  // A trend line stops at its ends; a ray carries on past its second point.
  if (d.tool === "trendline" && (time < t0 || time > t1)) return null;
  if (d.tool === "ray" && (b.time > a.time ? time < a.time : time > a.time)) return null;
  return a.price + ((b.price - a.price) * (time - a.time)) / (b.time - a.time);
}
