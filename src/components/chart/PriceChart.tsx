"use client";

import { useEffect, useRef, useState } from "react";
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type SeriesType,
  type UTCTimestamp,
} from "lightweight-charts";
import type { DrawStyle, DrawTool, Drawing, MagnetMode } from "@/lib/drawings";
import type { ChartType } from "@/lib/layout";
import type { BarFeed, ChartLink, FeedEvent, FeedNotice } from "@/lib/market/feed";
import { intervalSeconds, type Candle, type Interval } from "@/lib/market/types";
import type { Theme } from "@/lib/settings";
import { chartTime } from "@/lib/time";
import { DrawingLayer } from "./DrawingLayer";
import { DrawingToolbar } from "./DrawingToolbar";
import { TradeLines, type TradeLine, type TradeLineEvents } from "./TradeLines";
import { chartOptions, initialRange, rangesEqual } from "./chartShared";

type Props = {
  feed: BarFeed;
  /** Scroll/zoom + crosshair link with the Stochastics split. */
  link: ChartLink;
  /** This chart is the one the Stochastics split follows (the active chart). */
  linked: boolean;
  /** Crosshair / time link shared by all charts in the grid. */
  crossLink: ChartLink;
  crossSync: boolean;
  /** Scroll the other charts in the grid to the same dates. */
  timeSync: boolean;
  /** Scroll/zoom together with the Stochastics split. */
  sync: boolean;
  notice: FeedNotice;
  theme: Theme;
  chartType: ChartType;
  drawings: Drawing[];
  onDrawingsChange: (drawings: Drawing[]) => void;
  tool: DrawTool | null;
  toolStyle: DrawStyle | null;
  stayInDrawingMode: boolean;
  magnet: MagnetMode;
  onToolDone: () => void;
  /** A drawing was restyled: remember it as that tool's default. */
  onToolStyleChange: (tool: DrawTool, style: DrawStyle) => void;
  /** The bar under the crosshair, or the newest bar. */
  onBar?: (c: Candle | null) => void;
  /** Trades and orders on this symbol. */
  tradeLines: TradeLine[];
  tradeLineEvents: TradeLineEvents;
  /** Right-click at a price (for limit / stop orders). */
  /** Right-click (or "Place order") on a long/short position drawing: the order pop-up at x, y. */
  onPositionOrder: (d: Drawing, x: number, y: number) => void;
};

type MainSeries = ISeriesApi<SeriesType>;
const CLEAR = "rgba(0,0,0,0)";

export function PriceChart(props: Props) {
  const { feed, link, crossLink, theme, chartType, drawings, tool, toolStyle, stayInDrawingMode, magnet } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainRef = useRef<{ type: ChartType; series: MainSeries } | null>(null);
  const volumeRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const layerRef = useRef<DrawingLayer | null>(null);
  const linesRef = useRef<TradeLines | null>(null);
  const remountRef = useRef<(type: ChartType) => void>(() => {});
  const propsRef = useRef(props);
  /** Zoom and right-edge position, kept when the timeframe (and so the chart) changes. */
  const viewRef = useRef<View | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedRef = useRef<string | null>(null);

  useEffect(() => {
    propsRef.current = props;
  });

  // Create the chart once per feed and wire it to the feed and links.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid }, fontSize: 12 },
      crosshair: { mode: CrosshairMode.Normal },
      timeScale: { timeVisible: true, secondsVisible: false, rightOffset: 5 },
    });
    const volume = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "",
      lastValueVisible: false,
      priceLineVisible: false,
    });
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });

    const layer = new DrawingLayer(
      chart,
      el,
      () => feed.data,
      () => intervalSeconds(feed.interval),
      {
        onCommit: (ds) => propsRef.current.onDrawingsChange(ds),
        onSelect: (id) => {
          selectedRef.current = id;
          setSelectedId(id);
        },
        onToolDone: () => propsRef.current.onToolDone(),
      },
    );
    const lines = new TradeLines(chart, () => mainRef.current?.series ?? null, el, {
      onDrag: (...args) => propsRef.current.tradeLineEvents.onDrag(...args),
      onClose: (line) => propsRef.current.tradeLineEvents.onClose(line),
      preview: (...args) => propsRef.current.tradeLineEvents.preview(...args),
    });

    chartRef.current = chart;
    volumeRef.current = volume;
    layerRef.current = layer;
    linesRef.current = lines;
    lines.setLines(propsRef.current.tradeLines);
    // A new chart (new timeframe) starts with the symbol's drawings and the current tool.
    layer.setDrawings(propsRef.current.drawings);
    layer.setTool(propsRef.current.tool, propsRef.current.toolStyle);
    layer.stayInDrawingMode = propsRef.current.stayInDrawingMode;
    layer.magnet = propsRef.current.magnet;
    if (selectedRef.current) layer.selectDrawing(selectedRef.current);

    const mountSeries = (type: ChartType) => {
      const old = mainRef.current;
      if (old) {
        old.series.detachPrimitive(layer);
        chart.removeSeries(old.series);
      }
      const series = addMain(chart, type);
      series.attachPrimitive(layer);
      mainRef.current = { type, series };
      styleMain(type, series, propsRef.current.theme);
      series.setData(toItems(type, feed.data, propsRef.current.theme, feed.interval));
    };
    remountRef.current = mountSeries;
    mountSeries(propsRef.current.chartType);

    let hovering = false;
    const onFeed = (e: FeedEvent) => {
      const main = mainRef.current;
      if (!main) return;
      const t = propsRef.current.theme;
      if (e.type === "reset") {
        const saved = viewRef.current;
        main.series.setData(toItems(main.type, feed.data, t, feed.interval));
        volume.setData(feed.data.map((c) => toVolume(c, t, feed.interval)));
        const range = (saved && restoreView(saved, feed.data)) ?? initialRange(feed.data.length);
        if (range) chart.timeScale().setVisibleLogicalRange(range);
        layer.redraw();
        propsRef.current.onBar?.(feed.data.at(-1) ?? null);
      } else {
        const ha = main.type === "heikin" ? heikinAshi(feed.data) : null;
        for (const c of e.candles) {
          const i = lastIndexOf(feed.data, c.time);
          if (i >= 0) main.series.update(toItem(main.type, feed.data, i, t, ha, feed.interval));
          volume.update(toVolume(c, t, feed.interval));
        }
        if (!hovering) propsRef.current.onBar?.(feed.data.at(-1) ?? null);
      }
    };
    const stopFeed = feed.listen(onFeed);
    // Remember the view as the user scrolls and zooms.
    const rememberView = (r: { from: number; to: number } | null) => {
      const n = feed.data.length;
      if (!r || !n) return;
      const at = Math.min(n - 1, Math.max(0, Math.round(r.to)));
      viewRef.current = { count: r.to - r.from, gap: r.to - (n - 1), endTime: feed.data[at].time };
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(rememberView);
    // A feed that already has bars (switching to or from bar replay) won't send a reset.
    if (feed.data.length) onFeed({ type: "reset" });

    // Split-screen sync: scroll/zoom and crosshair.
    const synced = () => propsRef.current.sync && propsRef.current.linked;
    const onRange = (r: { from: number; to: number } | null) => {
      if (r && synced()) link.publishRange(r, chart);
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);
    const stopRange = link.onRange((r, source) => {
      if (source === chart || !synced()) return;
      const cur = chart.timeScale().getVisibleLogicalRange();
      if (!cur || !rangesEqual(cur, r)) chart.timeScale().setVisibleLogicalRange(r);
    });

    // Grid time sync: scroll the other charts to the same dates (by bar times, as charts differ).
    let applyingTime = false;
    const visibleTimes = () => {
      const r = chart.timeScale().getVisibleLogicalRange();
      if (!r || !feed.data.length) return null;
      const at = (i: number) => {
        const n = feed.data.length;
        const j = Math.min(n - 1, Math.max(0, Math.round(i)));
        return feed.data[j].time + (Math.round(i) - j) * intervalSeconds(feed.interval);
      };
      return { from: at(r.from), to: at(r.to) };
    };
    // Only the user's own scrolling and zooming is shared, not resets after new bars load.
    let userAt = 0;
    const touched = () => (userAt = Date.now());
    const dragged = (e: MouseEvent) => e.buttons && touched();
    el.addEventListener("wheel", touched, { passive: true });
    el.addEventListener("mousedown", touched);
    el.addEventListener("mousemove", dragged);
    el.addEventListener("touchstart", touched, { passive: true });
    chart.timeScale().subscribeVisibleLogicalRangeChange(() => {
      if (applyingTime || !propsRef.current.timeSync || Date.now() - userAt > 1000) return;
      const t = visibleTimes();
      if (t) crossLink.publishTimeRange(t, chart);
    });
    const stopTime = crossLink.onTimeRange((r, source) => {
      if (source === chart || !propsRef.current.timeSync || !feed.data.length) return;
      const size = intervalSeconds(feed.interval);
      const idx = (t: number) => {
        const i = barAtOrBefore(feed.data, t);
        const last = feed.data.length - 1;
        if (i >= last) return last + (t - feed.data[last].time) / size;
        return Math.max(0, i);
      };
      const next = { from: idx(r.from), to: idx(r.to) };
      if (next.to - next.from < 5) return;
      applyingTime = true;
      chart.timeScale().setVisibleLogicalRange(next);
      applyingTime = false;
    });

    chart.subscribeCrosshairMove((param) => {
      // Chart times are shifted into the display time zone: find the bar by index instead.
      const bar = typeof param.time === "number" && param.logical !== undefined ? feed.data[Math.round(param.logical)] : undefined;
      const time = bar?.time ?? null;
      hovering = time !== null;
      propsRef.current.onBar?.(bar ?? feed.data.at(-1) ?? null);
      if (!param.sourceEvent) return;
      if (propsRef.current.linked) link.publishHover(time, chart);
      if (propsRef.current.crossSync) crossLink.publishHover(time, chart);
    });
    const showHover = (time: number | null) => {
      const main = mainRef.current;
      // The bar containing `time` (charts in the grid may have different timeframes).
      const i = time === null ? -1 : barAtOrBefore(feed.data, time);
      const bar = i >= 0 ? feed.data[i] : undefined;
      if (main && bar && time !== null && time < bar.time + intervalSeconds(feed.interval)) {
        const t = chartTime(bar.time, feed.interval, propsRef.current.theme.timeZone);
        chart.setCrosshairPosition(bar.close, t as UTCTimestamp, main.series);
      } else chart.clearCrosshairPosition();
    };
    const stopHover = link.onHover((time, source) => {
      if (source !== chart && propsRef.current.linked) showHover(time);
    });
    const stopCross = crossLink.onHover((time, source) => {
      if (source !== chart && propsRef.current.crossSync) showHover(time);
    });

    // Right-click a long/short position drawing: open the order pop-up.
    const onContext = (e: MouseEvent) => {
      e.preventDefault();
      const d = layer.drawingAt(e);
      if (d && (d.tool === "long" || d.tool === "short")) propsRef.current.onPositionOrder(d, e.clientX, e.clientY);
    };
    el.addEventListener("contextmenu", onContext);

    // Drag up/down like TradingView: lightweight-charts only pans the price axis when it isn't
    // auto-scaling, so switch auto-scale off for the drag, and back on if it was a sideways drag.
    // Double-click the price axis to go back to auto-scale.
    let panStart: { y: number; auto: boolean } | null = null;
    const onPanDown = (e: MouseEvent) => {
      if (e.button !== 0 || e.defaultPrevented || propsRef.current.tool) return;
      if ((e.target as HTMLElement).closest("[data-trade-lines] *")) return;
      const box = el.getBoundingClientRect();
      if (e.clientX - box.left > chart.timeScale().width()) return; // the price axis scales itself
      const scale = mainRef.current?.series.priceScale();
      if (!scale) return;
      panStart = { y: e.clientY, auto: scale.options().autoScale };
      if (panStart.auto) scale.applyOptions({ autoScale: false });
    };
    const onPanUp = (e: MouseEvent) => {
      if (!panStart) return;
      if (panStart.auto && Math.abs(e.clientY - panStart.y) < 4) {
        mainRef.current?.series.priceScale().applyOptions({ autoScale: true });
      }
      panStart = null;
    };
    el.addEventListener("mousedown", onPanDown, true);
    window.addEventListener("mouseup", onPanUp);

    return () => {
      stopFeed();
      stopRange();
      stopTime();
      stopHover();
      stopCross();
      el.removeEventListener("contextmenu", onContext);
      el.removeEventListener("mousedown", onPanDown, true);
      window.removeEventListener("mouseup", onPanUp);
      el.removeEventListener("wheel", touched);
      el.removeEventListener("mousedown", touched);
      el.removeEventListener("mousemove", dragged);
      el.removeEventListener("touchstart", touched);
      layer.destroy();
      lines.destroy();
      mainRef.current?.series.detachPrimitive(layer);
      chart.remove();
      chartRef.current = null;
      mainRef.current = null;
      volumeRef.current = null;
      layerRef.current = null;
      linesRef.current = null;
      remountRef.current = () => {};
    };
  }, [feed, link, crossLink]);

  // Chart type: swap the main series.
  useEffect(() => {
    if (mainRef.current && mainRef.current.type !== chartType) remountRef.current(chartType);
  }, [chartType]);

  // Colors, grid and candle style.
  useEffect(() => {
    const chart = chartRef.current;
    const main = mainRef.current;
    if (!chart || !main) return;
    chart.applyOptions(chartOptions(theme));
    styleMain(main.type, main.series, theme);
    // Colors (hollow candles) and the time zone live in the data.
    main.series.setData(toItems(main.type, feed.data, theme, feed.interval));
    volumeRef.current?.applyOptions({ visible: theme.showVolume });
    volumeRef.current?.setData(feed.data.map((c) => toVolume(c, theme, feed.interval)));
  }, [theme, feed]);

  // Drawings, tool, magnet.
  useEffect(() => {
    layerRef.current?.setDrawings(drawings);
  }, [drawings]);
  useEffect(() => {
    layerRef.current?.setTool(tool, toolStyle);
  }, [tool, toolStyle]);
  useEffect(() => {
    if (layerRef.current) layerRef.current.stayInDrawingMode = stayInDrawingMode;
  }, [stayInDrawingMode]);
  useEffect(() => {
    if (layerRef.current) layerRef.current.magnet = magnet;
  }, [magnet]);

  // Trade and order lines.
  useEffect(() => {
    linesRef.current?.setLines(props.tradeLines);
  }, [props.tradeLines]);

  const selected = drawings.find((d) => d.id === selectedId) ?? null;

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="absolute inset-0" />

      {selected && (
        <DrawingToolbar
          drawing={selected}
          onChange={(patch) => {
            layerRef.current?.updateDrawing(selected.id, patch);
            if (patch.style) props.onToolStyleChange(selected.tool, patch.style);
          }}
          onDelete={() => layerRef.current?.deleteDrawing(selected.id)}
          onPlaceOrder={(x, y) => props.onPositionOrder(selected, x, y)}
        />
      )}

      {props.notice && (
        <div
          className={`absolute inset-x-0 top-12 z-10 mx-auto w-fit max-w-md rounded px-3 py-2 text-center text-sm ${
            props.notice.kind === "error"
              ? "bg-red-900/80 text-red-100"
              : "border border-[var(--border)] bg-[var(--panel)] text-[var(--text)]"
          }`}
        >
          {props.notice.text}
        </div>
      )}
    </div>
  );
}

function addMain(chart: IChartApi, type: ChartType): MainSeries {
  switch (type) {
    case "bars":
      return chart.addSeries(BarSeries);
    case "line":
      return chart.addSeries(LineSeries, { lineWidth: 2 });
    case "area":
      return chart.addSeries(AreaSeries, { lineWidth: 2 });
    default:
      return chart.addSeries(CandlestickSeries);
  }
}

function styleMain(type: ChartType, series: MainSeries, t: Theme) {
  const common = { priceLineVisible: t.priceLine, lastValueVisible: t.priceLine };
  switch (type) {
    case "bars":
      series.applyOptions({ ...common, upColor: t.upColor, downColor: t.downColor, thinBars: false });
      break;
    case "line":
      series.applyOptions({ ...common, color: t.accent });
      break;
    case "area":
      series.applyOptions({ ...common, lineColor: t.accent, topColor: `${t.accent}55`, bottomColor: `${t.accent}08` });
      break;
    case "hollow":
      // Colors come per bar (see toItems); these are fallbacks.
      series.applyOptions({ ...common, borderVisible: true, wickVisible: true, upColor: CLEAR, downColor: t.downColor });
      break;
    default:
      series.applyOptions({
        ...common,
        upColor: t.bodyVisible ? t.upColor : CLEAR,
        downColor: t.bodyVisible ? t.downColor : CLEAR,
        borderVisible: t.candleBorders,
        borderUpColor: t.borderUpColor,
        borderDownColor: t.borderDownColor,
        wickVisible: t.wickVisible,
        wickUpColor: t.wickUpColor,
        wickDownColor: t.wickDownColor,
      });
  }
}

/** Bars in the shape the main series wants. */
function toItems(type: ChartType, data: Candle[], t: Theme, interval: Interval) {
  const ha = type === "heikin" ? heikinAshi(data) : null;
  return data.map((_, i) => toItem(type, data, i, t, ha, interval));
}

/** Bar `i` for the main series; `ha` is the Heikin Ashi series when that's the chart type. */
function toItem(type: ChartType, data: Candle[], i: number, t: Theme, ha: Candle[] | null, interval: Interval) {
  const c = ha?.[i] ?? data[i];
  const time = chartTime(c.time, interval, t.timeZone) as UTCTimestamp;
  switch (type) {
    case "line":
    case "area":
      return { time, value: c.close };
    case "hollow": {
      // TradingView's hollow candles: hollow when close > open; colored by the previous close.
      const color = c.close >= (data[i - 1]?.close ?? c.open) ? t.upColor : t.downColor;
      return {
        time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        color: c.close > c.open ? CLEAR : color,
        borderColor: color,
        wickColor: color,
      };
    }
    default:
      return { time, open: c.open, high: c.high, low: c.low, close: c.close };
  }
}

function heikinAshi(data: Candle[]): Candle[] {
  const out: Candle[] = [];
  data.forEach((c, i) => {
    const close = (c.open + c.high + c.low + c.close) / 4;
    const prev = out[i - 1];
    const open = prev ? (prev.open + prev.close) / 2 : (c.open + c.close) / 2;
    out.push({ ...c, open, close, high: Math.max(c.high, open, close), low: Math.min(c.low, open, close) });
  });
  return out;
}

function toVolume(c: Candle, t: Theme, interval: Interval) {
  return {
    time: chartTime(c.time, interval, t.timeZone) as UTCTimestamp,
    value: c.volume,
    color: `${c.close >= c.open ? t.upColor : t.downColor}80`,
  };
}

function lastIndexOf(data: Candle[], time: number) {
  for (let i = data.length - 1; i >= 0; i--) {
    if (data[i].time === time) return i;
    if (data[i].time < time) return -1;
  }
  return -1;
}

/** Index of the last bar starting at or before `time`. */
type View = {
  /** Bars across the chart (the zoom). */
  count: number;
  /** Bars of empty space right of the last bar; negative when scrolled back into history. */
  gap: number;
  /** Time of the bar at the right edge, for a chart scrolled back. */
  endTime: number;
};

/** The same zoom and right-edge space on new data (another timeframe). */
function restoreView(v: View, data: Candle[]) {
  const n = data.length;
  if (!n) return null;
  const count = Math.max(10, v.count);
  const to = v.gap >= -2 ? n - 1 + v.gap : Math.max(count / 2, barAtOrBefore(data, v.endTime));
  return { from: to - count, to };
}

function barAtOrBefore(data: Candle[], time: number) {
  let lo = 0;
  let hi = data.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (data[mid].time <= time) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}
