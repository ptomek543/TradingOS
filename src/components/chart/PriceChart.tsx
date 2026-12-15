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
  LineStyle,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type SeriesType,
  type UTCTimestamp,
} from "lightweight-charts";
import type { DrawStyle, DrawTool, Drawing, MagnetMode } from "@/lib/drawings";
import type { ChartType } from "@/lib/layout";
import type { BarFeed, ChartLink, FeedEvent, FeedNotice } from "@/lib/market/feed";
import { intervalSeconds, secondsOf, type Candle, type Interval } from "@/lib/market/types";
import type { Theme } from "@/lib/settings";
import { chartTime } from "@/lib/time";
import { Countdown } from "./Countdown";
import { DrawingLayer } from "./DrawingLayer";
import { DrawingToolbar } from "./DrawingToolbar";
import { chartOptions, initialRange, rangesEqual } from "./chartShared";

type Props = {
  feed: BarFeed;
  /** Scroll/zoom + crosshair link with the Stochastics split. */
  link: ChartLink;
  /** This chart is the one the Stochastics split follows (the active chart). */
  linked: boolean;
  /** Crosshair link shared by all charts in the grid. */
  crossLink: ChartLink;
  crossSync: boolean;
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
  /** Prices of active alerts on this symbol, drawn as lines. */
  alertPrices: number[];
  onAlertForDrawing: (drawingId: string) => void;
  /** Bar replay start picking: the next click on the chart picks a time. */
  onPickTime: ((time: number) => void) | null;
};

type MainSeries = ISeriesApi<SeriesType>;
const CLEAR = "rgba(0,0,0,0)";
const ALERT_COLOR = "#f7a600";

export function PriceChart(props: Props) {
  const { feed, link, crossLink, theme, chartType, drawings, tool, toolStyle, stayInDrawingMode, magnet } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainRef = useRef<{ type: ChartType; series: MainSeries } | null>(null);
  const volumeRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const layerRef = useRef<DrawingLayer | null>(null);
  const countdownRef = useRef<Countdown | null>(null);
  const alertLinesRef = useRef<IPriceLine[]>([]);
  const remountRef = useRef<(type: ChartType) => void>(() => {});
  const redrawAlertsRef = useRef<() => void>(() => {});
  const propsRef = useRef(props);
  const [selectedId, setSelectedId] = useState<string | null>(null);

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
        onSelect: setSelectedId,
        onToolDone: () => propsRef.current.onToolDone(),
      },
    );
    const countdown = new Countdown(
      () => feed.data.at(-1),
      () => feed.interval,
      () => {
        const t = propsRef.current.theme;
        const last = feed.data.at(-1);
        return { back: last && last.close < last.open ? t.downColor : t.upColor, text: "#ffffff" };
      },
    );

    chartRef.current = chart;
    volumeRef.current = volume;
    layerRef.current = layer;
    countdownRef.current = countdown;

    const drawAlertLines = () => {
      const main = mainRef.current;
      if (!main) return;
      for (const l of alertLinesRef.current) main.series.removePriceLine(l);
      alertLinesRef.current = propsRef.current.alertPrices.map((price) =>
        main.series.createPriceLine({
          price,
          color: ALERT_COLOR,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: "⏰",
        }),
      );
    };

    const mountSeries = (type: ChartType) => {
      const old = mainRef.current;
      if (old) {
        old.series.detachPrimitive(layer);
        old.series.detachPrimitive(countdown);
        alertLinesRef.current = [];
        chart.removeSeries(old.series);
      }
      const series = addMain(chart, type);
      series.attachPrimitive(layer);
      series.attachPrimitive(countdown);
      mainRef.current = { type, series };
      styleMain(type, series, propsRef.current.theme);
      series.setData(toItems(type, feed.data, propsRef.current.theme, feed.interval));
      drawAlertLines();
    };
    remountRef.current = mountSeries;
    redrawAlertsRef.current = drawAlertLines;
    mountSeries(propsRef.current.chartType);

    let hovering = false;
    const onFeed = (e: FeedEvent) => {
      const main = mainRef.current;
      if (!main) return;
      const t = propsRef.current.theme;
      if (e.type === "reset") {
        chart.applyOptions({ timeScale: { secondsVisible: secondsOf(feed.interval) !== null } });
        main.series.setData(toItems(main.type, feed.data, t, feed.interval));
        volume.setData(feed.data.map((c) => toVolume(c, t, feed.interval)));
        const range = initialRange(feed.data.length);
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

    // Bar replay: pick the start by clicking.
    chart.subscribeClick((param) => {
      const pick = propsRef.current.onPickTime;
      const bar = param.logical === undefined ? undefined : feed.data[Math.round(param.logical)];
      if (pick && bar) pick(bar.time);
    });

    return () => {
      stopFeed();
      stopRange();
      stopHover();
      stopCross();
      layer.destroy();
      // Detach first: the countdown's timer would keep repainting a removed chart.
      mainRef.current?.series.detachPrimitive(countdown);
      mainRef.current?.series.detachPrimitive(layer);
      chart.remove();
      chartRef.current = null;
      mainRef.current = null;
      volumeRef.current = null;
      layerRef.current = null;
      countdownRef.current = null;
      alertLinesRef.current = [];
      remountRef.current = () => {};
      redrawAlertsRef.current = () => {};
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
    if (countdownRef.current) countdownRef.current.enabled = theme.countdown && feed.live;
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

  // Alert lines.
  const alertKey = props.alertPrices.join(",");
  useEffect(() => {
    redrawAlertsRef.current();
  }, [alertKey]);

  // Replay start picking: the drawing layer steps aside and the crosshair becomes a marker.
  const picking = props.onPickTime !== null;
  useEffect(() => {
    if (layerRef.current) layerRef.current.enabled = !picking;
    chartRef.current?.applyOptions({
      crosshair: {
        vertLine: picking
          ? { color: theme.accent, width: 2, style: LineStyle.Solid, labelBackgroundColor: theme.accent }
          : { color: "#9598a1", width: 1, style: LineStyle.LargeDashed, labelBackgroundColor: "#131722" },
      },
    });
  }, [picking, theme.accent, feed]);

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
          onAlert={() => props.onAlertForDrawing(selected.id)}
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
