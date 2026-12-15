"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------
export type Theme = {
  /** Page */
  background: string;
  panel: string;
  border: string;
  text: string;
  accent: string;
  /** Chart */
  chartBackground: string;
  gridVertical: boolean;
  gridHorizontal: boolean;
  gridColor: string;
  /** Candles: body, border and wick each have an on/off and up/down colors. */
  bodyVisible: boolean;
  upColor: string;
  downColor: string;
  candleBorders: boolean;
  borderUpColor: string;
  borderDownColor: string;
  wickVisible: boolean;
  wickUpColor: string;
  wickDownColor: string;
  /** Dotted line and label at the last price. */
  priceLine: boolean;
  /** Time left in the current bar, under the last-price label. */
  countdown: boolean;
  showVolume: boolean;
  /** IANA zone the chart's times are shown in, or "local". */
  timeZone: string;
  /** Bumped when a saved theme needs a one-off fix (see Workspace). */
  version?: number;
};

/** 2: volume hidden by default. */
export const THEME_VERSION = 2;

export const DEFAULT_THEME: Theme = {
  background: "#0b0e14",
  panel: "#0f131a",
  border: "#2a2e39",
  text: "#d1d4dc",
  accent: "#2962ff",
  chartBackground: "#0b0e14",
  gridVertical: true,
  gridHorizontal: true,
  gridColor: "#1b1f2a",
  bodyVisible: true,
  upColor: "#26a69a",
  downColor: "#ef5350",
  candleBorders: true,
  borderUpColor: "#26a69a",
  borderDownColor: "#ef5350",
  wickVisible: true,
  wickUpColor: "#26a69a",
  wickDownColor: "#ef5350",
  priceLine: true,
  countdown: true,
  showVolume: false,
  timeZone: "America/New_York",
  version: THEME_VERSION,
};

/** Fills in keys added since a theme was saved, and applies one-off fixes. */
export function upgradeTheme(saved: Partial<Theme>): Theme {
  const t = { ...DEFAULT_THEME, ...saved };
  if ((saved.version ?? 1) < 2) {
    // Borders used to follow the body colors; volume is now off by default.
    t.borderUpColor = saved.upColor ?? DEFAULT_THEME.borderUpColor;
    t.borderDownColor = saved.downColor ?? DEFAULT_THEME.borderDownColor;
    t.showVolume = false;
    t.version = THEME_VERSION;
  }
  return t;
}

/** CSS variables the page chrome reads its colors from. */
export function themeVars(t: Theme): React.CSSProperties {
  return {
    "--bg": t.background,
    "--panel": t.panel,
    "--border": t.border,
    "--text": t.text,
    "--muted": `color-mix(in srgb, ${t.text} 55%, ${t.panel})`,
    "--hover": `color-mix(in srgb, ${t.text} 9%, ${t.panel})`,
    "--accent": t.accent,
    "--up": t.upColor,
    "--down": t.downColor,
  } as React.CSSProperties;
}

// ---------------------------------------------------------------------------
// Stochastic (TradingView's built-in "Stochastic")
// ---------------------------------------------------------------------------
export type PlotStyle = "line" | "histogram";

export type PlotConfig = {
  visible: boolean;
  color: string;
  width: 1 | 2 | 3 | 4;
  style: PlotStyle;
};

export type LevelConfig = { visible: boolean; color: string; value: number };

export type StochConfig = {
  id: string;
  /** Eye toggle in the legend: hides the plots but keeps the pane. */
  hidden: boolean;
  kLength: number;
  kSmoothing: number;
  dSmoothing: number;
  k: PlotConfig;
  d: PlotConfig;
  upper: LevelConfig;
  lower: LevelConfig;
  background: { visible: boolean; color: string; opacity: number };
};

export const MAX_STOCHS = 4;

const newId = () => Math.random().toString(36).slice(2, 10);

/** TradingView's defaults for the built-in Stochastic. */
export function defaultStoch(id = newId()): StochConfig {
  return {
    id,
    hidden: false,
    kLength: 14,
    kSmoothing: 1,
    dSmoothing: 3,
    k: { visible: true, color: "#2962ff", width: 1, style: "line" },
    d: { visible: true, color: "#ff6d00", width: 1, style: "line" },
    upper: { visible: true, color: "#787b86", value: 80 },
    lower: { visible: true, color: "#787b86", value: 20 },
    background: { visible: true, color: "#2196f3", opacity: 0.1 },
  };
}

/** The four-Stochastic setup from the user's TradingView layout (top to bottom). */
export function presetStochs(): StochConfig[] {
  const mine = (kLength: number, dSmoothing: number, dColor: string): StochConfig => ({
    // Stable ids, so edits made before anything is saved still match.
    ...defaultStoch(`preset-${kLength}`),
    kLength,
    kSmoothing: 1,
    dSmoothing,
    k: { visible: false, color: "#2962ff", width: 1, style: "line" },
    d: { visible: true, color: dColor, width: 1, style: "histogram" },
    upper: { visible: true, color: "#ffffff", value: 80 },
    lower: { visible: true, color: "#ffffff", value: 20 },
    background: { visible: true, color: "#434651", opacity: 0.35 },
  });
  return [
    mine(9, 3, "#e1d0fa"),
    mine(14, 3, "#ead5f7"),
    mine(40, 4, "#d0a3f7"),
    mine(60, 10, "#b26ef7"),
  ];
}

// ---------------------------------------------------------------------------
// Persistence (localStorage, hydration-safe)
// ---------------------------------------------------------------------------
const listeners = new Set<() => void>();
/** Called on every save made by the app (not on writes from account sync). */
const writeHooks = new Set<(key: string, raw: string) => void>();

export function onLocalWrite(fn: (key: string, raw: string) => void) {
  writeHooks.add(fn);
  return () => void writeHooks.delete(fn);
}

/** Replaces a stored value from elsewhere (the account), updating the page. */
export function storeRaw(key: string, raw: string) {
  localStorage.setItem(key, raw);
  listeners.forEach((l) => l());
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  window.addEventListener("storage", fn);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", fn);
  };
};

/**
 * Like useState, but saved to localStorage. Renders `fallback` on the server
 * and on the first client render, then the stored value.
 */
export function usePersistentState<T>(key: string, fallback: () => T) {
  const raw = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(key),
    () => null,
  );

  // `fallback` is a factory, called only when nothing valid is stored.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const value = useMemo<T>(() => parse(raw) ?? fallback(), [raw]);

  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      const prev = parse<T>(localStorage.getItem(key)) ?? fallback();
      const v = typeof next === "function" ? (next as (p: T) => T)(prev) : next;
      const raw = JSON.stringify(v);
      if (raw === localStorage.getItem(key)) return;
      localStorage.setItem(key, raw);
      listeners.forEach((l) => l());
      writeHooks.forEach((h) => h(key, raw));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );

  return [value, set] as const;
}

function parse<T>(raw: string | null): T | null {
  if (raw == null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
