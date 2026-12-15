"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { stochastic, type StochPoint } from "@/lib/indicators/stochastic";
import type { BarFeed, ChartLink } from "@/lib/market/feed";
import { secondsOf, type Candle } from "@/lib/market/types";
import type { PlotConfig, StochConfig, Theme } from "@/lib/settings";
import { chartTime } from "@/lib/time";
import { chartOptions, initialRange, rangesEqual } from "./chartShared";
import { StochBands } from "./StochBands";

type Props = {
  feed: BarFeed;
  link: ChartLink;
  sync: boolean;
  theme: Theme;
  stochs: StochConfig[];
  onEditStoch: (id: string) => void;
  onRemoveStoch: (id: string) => void;
  onToggleStoch: (id: string) => void;
};

type PlotSeries = ISeriesApi<"Line"> | ISeriesApi<"Histogram">;

/** The chart objects behind one Stochastic pane. */
type StochSeries = {
  cfg: StochConfig;
  /** Invisible series that keeps the pane's 0–100 scale and carries the bands. */
  anchor: ISeriesApi<"Line">;
  k: PlotSeries;
  d: PlotSeries;
  bands: StochBands;
  points: StochPoint[];
};

const FIXED_0_100 = () => ({ priceRange: { minValue: 0, maxValue: 100 } });

/** Which parts of the config need series re-created (not just restyled). */
const structureKey = (stochs: StochConfig[]) =>
  stochs.map((s) => `${s.id}:${s.k.style}:${s.d.style}`).join("|");

/** The split-screen chart on the right: one pane per Stochastic, stacked. */
export function StochChart({ feed, link, sync, theme, stochs, onEditStoch, onRemoveStoch, onToggleStoch }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const stochRef = useRef<StochSeries[]>([]);
  const builtKeyRef = useRef<string | null>(null);
  const hoverTimeRef = useRef<number | null>(null);
  const resizeObsRef = useRef<ResizeObserver | null>(null);
  const syncRef = useRef(sync);
  const tzRef = useRef(theme.timeZone);
  /** Bar time as shown on the chart (shifted into the display time zone). */
  const shift = useCallback((t: number) => chartTime(t, feed.interval, tzRef.current), [feed]);

  const [legendTops, setLegendTops] = useState<Record<string, number>>({});
  const [legendValues, setLegendValues] = useState<Record<string, StochPoint | undefined>>({});

  useEffect(() => {
    syncRef.current = sync;
  }, [sync]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid }, fontSize: 11 },
      crosshair: { mode: CrosshairMode.Normal },
      timeScale: { timeVisible: true, secondsVisible: false, rightOffset: 5 },
    });
    chartRef.current = chart;

    const refreshLegend = () => setLegendValues(valuesAt(stochRef.current, hoverTimeRef.current));

    chart.subscribeCrosshairMove((param) => {
      // Chart times are shifted into the display time zone: find the bar by index instead.
      const bar = typeof param.time === "number" && param.logical !== undefined ? feed.data[Math.round(param.logical)] : undefined;
      hoverTimeRef.current = bar?.time ?? null;
      refreshLegend();
      if (param.sourceEvent) link.publishHover(hoverTimeRef.current, chart);
    });

    const measure = () => {
      const box = el.getBoundingClientRect();
      const tops: Record<string, number> = {};
      stochRef.current.forEach((s, i) => {
        const paneEl = chart.panes()[i]?.getHTMLElement();
        if (paneEl) tops[s.cfg.id] = paneEl.getBoundingClientRect().top - box.top;
      });
      setLegendTops(tops);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    resizeObsRef.current = ro;

    const stopFeed = feed.listen((e) => {
      if (e.type === "reset") {
        chart.applyOptions({ timeScale: { secondsVisible: secondsOf(feed.interval) !== null } });
        for (const s of stochRef.current) setStochData(s, feed.data, shift);
        const range = initialRange(feed.data.length);
        if (range) chart.timeScale().setVisibleLogicalRange(range);
      } else {
        for (const s of stochRef.current) updateStochLast(s, feed.data, shift);
      }
      refreshLegend();
    });

    const onRange = (r: { from: number; to: number } | null) => {
      if (r && syncRef.current) link.publishRange(r, chart);
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);
    const stopRange = link.onRange((r, source) => {
      if (source === chart || !syncRef.current) return;
      const cur = chart.timeScale().getVisibleLogicalRange();
      if (!cur || !rangesEqual(cur, r)) chart.timeScale().setVisibleLogicalRange(r);
    });
    const stopHover = link.onHover((time, source) => {
      if (source === chart) return;
      hoverTimeRef.current = time;
      refreshLegend();
      const first = stochRef.current[0];
      const p = time === null || !first ? undefined : findPoint(first.points, time);
      if (first && p && time !== null) chart.setCrosshairPosition(p.d ?? p.k ?? 50, shift(time) as UTCTimestamp, first.anchor);
      else chart.clearCrosshairPosition();
    });

    return () => {
      stopFeed();
      stopRange();
      stopHover();
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      resizeObsRef.current = null;
      stochRef.current = [];
      builtKeyRef.current = null;
    };
  }, [feed, link, shift]);

  // Also when the chart is re-created for a new feed (bar replay).
  useEffect(() => {
    chartRef.current?.applyOptions(chartOptions(theme));
    if (tzRef.current !== theme.timeZone) {
      tzRef.current = theme.timeZone;
      for (const s of stochRef.current) setStochData(s, feed.data, shift);
    }
  }, [theme, feed, shift]);

  // Re-create series when the set or plot types change, otherwise restyle.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const key = structureKey(stochs);
    if (key !== builtKeyRef.current) {
      for (const s of stochRef.current) {
        chart.removeSeries(s.anchor);
        chart.removeSeries(s.k);
        chart.removeSeries(s.d);
      }
      while (chart.panes().length > 1) chart.removePane(chart.panes().length - 1);

      stochRef.current = stochs.map((cfg, pane) => {
        const anchor = chart.addSeries(
          LineSeries,
          {
            color: "transparent",
            lineVisible: false,
            pointMarkersVisible: false,
            lastValueVisible: false,
            priceLineVisible: false,
            crosshairMarkerVisible: false,
            autoscaleInfoProvider: FIXED_0_100,
          },
          pane,
        );
        const bands = new StochBands(cfg);
        anchor.attachPrimitive(bands);
        const k = addPlot(chart, cfg.k, pane);
        const d = addPlot(chart, cfg.d, pane);
        chart.priceScale("right", pane).applyOptions({ scaleMargins: { top: 0.08, bottom: 0.08 } });
        return { cfg, anchor, k, d, bands, points: [] };
      });
      builtKeyRef.current = key;
    }

    stochRef.current.forEach((s, i) => {
      const cfg = stochs[i];
      s.cfg = cfg;
      s.bands.setBands(cfg);
      s.anchor.applyOptions({ visible: !cfg.hidden });
      s.k.applyOptions(plotOptions(cfg.k, cfg.hidden));
      s.d.applyOptions(plotOptions(cfg.d, cfg.hidden));
      setStochData(s, feed.data, shift);
    });
    setLegendValues(valuesAt(stochRef.current, hoverTimeRef.current));

    // Pane elements change on rebuild: watch them so legends follow resizes.
    const frame = requestAnimationFrame(() => {
      const ro = resizeObsRef.current;
      const el = containerRef.current;
      if (!ro || !el) return;
      ro.disconnect();
      ro.observe(el);
      for (const p of chart.panes()) {
        const paneEl = p.getHTMLElement();
        if (paneEl) ro.observe(paneEl);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [stochs, feed, shift]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="absolute inset-0" />
      {stochs.map((s) => {
        const top = legendTops[s.id];
        if (top === undefined) return null;
        const v = legendValues[s.id];
        return (
          <div key={s.id} className="group absolute left-2 z-10 flex items-center gap-2 text-xs" style={{ top: top + 4 }}>
            <span className={s.hidden ? "text-[var(--muted)]" : ""}>
              Stoch {s.kLength} {s.kSmoothing} {s.dSmoothing}
            </span>
            {!s.hidden && s.k.visible && v?.k !== undefined && (
              <span className="tabular-nums" style={{ color: s.k.color }}>{v.k.toFixed(2)}</span>
            )}
            {!s.hidden && s.d.visible && v?.d !== undefined && (
              <span className="tabular-nums" style={{ color: s.d.color }}>{v.d.toFixed(2)}</span>
            )}
            <span className="flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
              <LegendButton title={s.hidden ? "Show" : "Hide"} onClick={() => onToggleStoch(s.id)}>
                {s.hidden ? "◌" : "◉"}
              </LegendButton>
              <LegendButton title="Settings" onClick={() => onEditStoch(s.id)}>⚙</LegendButton>
              <LegendButton title="Remove" onClick={() => onRemoveStoch(s.id)}>✕</LegendButton>
            </span>
          </div>
        );
      })}
    </div>
  );
}

function LegendButton({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      title={title}
      onClick={onClick}
      className="flex h-5 w-5 items-center justify-center rounded bg-[var(--panel)] text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
    >
      {children}
    </button>
  );
}

function addPlot(chart: IChartApi, p: PlotConfig, pane: number): PlotSeries {
  const common = {
    priceFormat: { type: "price" as const, precision: 2, minMove: 0.01 },
    priceLineVisible: false,
    autoscaleInfoProvider: FIXED_0_100,
  };
  return p.style === "histogram"
    ? chart.addSeries(HistogramSeries, common, pane)
    : chart.addSeries(LineSeries, { ...common, crosshairMarkerVisible: false }, pane);
}

function plotOptions(p: PlotConfig, hidden: boolean) {
  return p.style === "histogram"
    ? { visible: p.visible && !hidden, color: p.color }
    : { visible: p.visible && !hidden, color: p.color, lineWidth: p.width };
}

function setStochData(s: StochSeries, data: Candle[], shift: (t: number) => number) {
  s.points = stochastic(data, s.cfg.kLength, s.cfg.kSmoothing, s.cfg.dSmoothing);
  s.anchor.setData(data.map((c) => ({ time: shift(c.time) as UTCTimestamp, value: 50 })));
  s.k.setData(s.points.map((p) => point(shift(p.time), p.k)));
  s.d.setData(s.points.map((p) => point(shift(p.time), p.d)));
}

/** Live tick: recompute and push only the newest bar. */
function updateStochLast(s: StochSeries, data: Candle[], shift: (t: number) => number) {
  const { kLength, kSmoothing, dSmoothing } = s.cfg;
  const tail = data.slice(-(kLength + kSmoothing + dSmoothing));
  const last = stochastic(tail, kLength, kSmoothing, dSmoothing).at(-1);
  if (!last) return;
  const pts = s.points;
  if (pts.at(-1)?.time === last.time) pts[pts.length - 1] = last;
  else pts.push(last);
  s.anchor.update({ time: shift(last.time) as UTCTimestamp, value: 50 });
  s.k.update(point(shift(last.time), last.k));
  s.d.update(point(shift(last.time), last.d));
}

function point(time: number, value: number | undefined) {
  return value === undefined ? { time: time as UTCTimestamp } : { time: time as UTCTimestamp, value };
}

function valuesAt(series: StochSeries[], time: number | null) {
  const out: Record<string, StochPoint | undefined> = {};
  for (const s of series) out[s.cfg.id] = time === null ? s.points.at(-1) : findPoint(s.points, time);
  return out;
}

function findPoint(pts: StochPoint[], time: number) {
  let lo = 0;
  let hi = pts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].time === time) return pts[mid];
    if (pts[mid].time < time) lo = mid + 1;
    else hi = mid - 1;
  }
  return undefined;
}
