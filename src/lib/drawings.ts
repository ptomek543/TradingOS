export type DrawTool = "trendline" | "ray" | "hline" | "fib" | "rect" | "text" | "measure";

export type LineStyleName = "solid" | "dashed" | "dotted";

export type DrawStyle = {
  color: string;
  width: 1 | 2 | 3 | 4;
  lineStyle: LineStyleName;
  /** Rectangle / fib / measure fill. */
  fillColor: string;
  fillOpacity: number;
  /** Text tool. */
  fontSize: number;
  /** Show the price label (horizontal line) or level prices (fib). */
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

export const TOOLS: { id: DrawTool; label: string; icon: string; points: 1 | 2 }[] = [
  { id: "trendline", label: "Trend line", icon: "╱", points: 2 },
  { id: "ray", label: "Ray", icon: "↗", points: 2 },
  { id: "hline", label: "Horizontal line", icon: "─", points: 1 },
  { id: "fib", label: "Fib retracement", icon: "≡", points: 2 },
  { id: "rect", label: "Rectangle", icon: "▭", points: 2 },
  { id: "text", label: "Text", icon: "T", points: 1 },
  { id: "measure", label: "Measure", icon: "⇕", points: 2 },
];

export const pointsFor = (tool: DrawTool) => TOOLS.find((t) => t.id === tool)!.points;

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
  hline: { ...base, color: "#f7a600", width: 1 },
  fib: { ...base, color: "#787b86", width: 1, fillOpacity: 0.06 },
  rect: { ...base, color: "#9c27b0", width: 1, fillColor: "#9c27b0", fillOpacity: 0.2 },
  text: { ...base, color: "#d1d4dc" },
  measure: { ...base, color: "#2962ff", width: 1, fillOpacity: 0.2 },
};

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
