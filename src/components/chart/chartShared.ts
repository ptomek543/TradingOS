import { ColorType, type DeepPartial, type ChartOptions } from "lightweight-charts";
import type { Theme } from "@/lib/settings";

/** Theme-driven options shared by the price chart and the Stochastics chart. */
export function chartOptions(theme: Theme): DeepPartial<ChartOptions> {
  return {
    layout: {
      background: { type: ColorType.Solid, color: theme.chartBackground },
      textColor: theme.text,
      panes: { separatorColor: theme.border },
    },
    grid: {
      vertLines: { visible: theme.gridVertical, color: theme.gridColor },
      horzLines: { visible: theme.gridHorizontal, color: theme.gridColor },
    },
    rightPriceScale: { borderColor: theme.border },
    timeScale: { borderColor: theme.border },
  };
}

/** Show the newest ~200 bars rather than squeezing in the whole history. */
export function initialRange(bars: number) {
  if (!bars) return null;
  return { from: Math.max(0, bars - 200), to: bars + 5 };
}

export function rangesEqual(a: { from: number; to: number }, b: { from: number; to: number }) {
  return Math.abs(a.from - b.from) < 0.01 && Math.abs(a.to - b.to) < 0.01;
}
