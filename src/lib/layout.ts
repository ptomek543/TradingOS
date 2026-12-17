import type { Interval } from "./market/types";
import type { StochConfig } from "./settings";

export type ChartType = "candles" | "hollow" | "bars" | "heikin" | "line" | "area";

export const CHART_TYPES: { value: ChartType; label: string; icon: string }[] = [
  { value: "candles", label: "Candles", icon: "🕯" },
  { value: "hollow", label: "Hollow candles", icon: "▯" },
  { value: "bars", label: "Bars", icon: "┤" },
  { value: "heikin", label: "Heikin Ashi", icon: "◧" },
  { value: "line", label: "Line", icon: "〰" },
  { value: "area", label: "Area", icon: "◿" },
];

/** One chart in the grid. */
export type ChartCell = { id: string; symbol: string; interval: Interval; chartType: ChartType };

export type GridKind = "1" | "2v" | "2h" | "3v" | "3" | "4";

export const GRIDS: { value: GridKind; label: string; count: number }[] = [
  { value: "1", label: "1 chart", count: 1 },
  { value: "2v", label: "2 charts, side by side", count: 2 },
  { value: "2h", label: "2 charts, stacked", count: 2 },
  { value: "3v", label: "3 charts, side by side", count: 3 },
  { value: "3", label: "3 charts, one big", count: 3 },
  { value: "4", label: "4 charts", count: 4 },
];

export type Layout = {
  grid: GridKind;
  cells: ChartCell[];
  /** The chart the top bar, order ticket and indicators act on. */
  active: number;
  /** Move the crosshair on all charts together. */
  crosshairSync: boolean;
  /** All charts use the same timeframe. */
  intervalSync: boolean;
  /** Scrolling one chart scrolls the others to the same dates. */
  timeSync: boolean;
};

const newId = () => Math.random().toString(36).slice(2, 10);

export function defaultLayout(symbols: string[] = ["NQ1!"], interval: Interval = "15m"): Layout {
  const count = Math.min(4, Math.max(1, symbols.length));
  const grid: GridKind = count === 1 ? "1" : count === 2 ? "2v" : count === 3 ? "3v" : "4";
  return {
    grid,
    cells: symbols.slice(0, count).map((symbol) => ({ id: newId(), symbol, interval, chartType: "candles" })),
    active: 0,
    crosshairSync: true,
    intervalSync: true,
    timeSync: true,
  };
}

/** Switches grid; new charts copy the active one, extra charts are dropped. */
export function setGrid(layout: Layout, grid: GridKind): Layout {
  const count = GRIDS.find((g) => g.value === grid)!.count;
  const src = layout.cells[layout.active] ?? layout.cells[0];
  const cells = layout.cells.slice(0, count);
  while (cells.length < count) cells.push({ ...src, id: newId() });
  return { ...layout, grid, cells, active: Math.min(layout.active, count - 1) };
}

/** A named snapshot of the charts (and indicators), like TradingView's layouts. */
export type SavedLayout = {
  id: string;
  name: string;
  savedAt: number;
  layout: Layout;
  stochs: StochConfig[];
};

export const newLayoutId = newId;
