import { ColorType, type DeepPartial, type ChartOptions } from "lightweight-charts";
import type { Theme } from "@/lib/settings";

/** Theme-driven options shared by the price chart and the Stochastics chart. */
export function chartOptions(theme: Theme): DeepPartial<ChartOptions> {
  return {
    layout: {
      background: { type: ColorType.Solid, color: theme.chartBackground },
      textColor: mixHex(theme.text, theme.chartBackground, 0.62),
      fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Inter', 'Segoe UI', system-ui, sans-serif",
      attributionLogo: false,
      panes: { separatorColor: theme.border },
    },
    grid: {
      vertLines: { visible: theme.gridVertical, color: theme.gridColor },
      horzLines: { visible: theme.gridHorizontal, color: theme.gridColor },
    },
    rightPriceScale: { borderVisible: false },
    timeScale: { borderVisible: false },
    crosshair: {
      vertLine: { color: `${theme.text}55`, labelBackgroundColor: "#3a3a3c" },
      horzLine: { color: `${theme.text}55`, labelBackgroundColor: "#3a3a3c" },
    },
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

/** `a` blended into `b` (share of `a`), as hex: the chart library can't read CSS color-mix(). */
function mixHex(a: string, b: string, share: number) {
  const rgb = (h: string) => {
    const m = /^#?([0-9a-f]{6})/i.exec(h);
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const x = rgb(a);
  const y = rgb(b);
  if (!x || !y) return a;
  return `#${x.map((v, i) => Math.round(v * share + y[i] * (1 - share)).toString(16).padStart(2, "0")).join("")}`;
}
