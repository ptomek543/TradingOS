"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import type { DrawStyle, DrawTool, Drawing } from "@/lib/drawings";
import type { CandleFeed, ChartLink, FeedNotice } from "@/lib/market/feed";
import { INTERVAL_SECONDS, secondsOf, type Candle } from "@/lib/market/types";
import type { Theme } from "@/lib/settings";
import { DrawingLayer } from "./DrawingLayer";
import { DrawingToolbar } from "./DrawingToolbar";
import { chartOptions, initialRange, rangesEqual } from "./chartShared";

type Props = {
  feed: CandleFeed;
  link: ChartLink;
  sync: boolean;
  notice: FeedNotice;
  theme: Theme;
  drawings: Drawing[];
  onDrawingsChange: (drawings: Drawing[]) => void;
  tool: DrawTool | null;
  toolStyle: DrawStyle | null;
  stayInDrawingMode: boolean;
  onToolDone: () => void;
  /** A drawing was restyled: remember it as that tool's default. */
  onToolStyleChange: (tool: DrawTool, style: DrawStyle) => void;
  onLastPrice?: (c: Candle | null) => void;
};

export function PriceChart(props: Props) {
  const { feed, link, sync, notice, theme, drawings, tool, toolStyle, stayInDrawingMode } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candlesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const layerRef = useRef<DrawingLayer | null>(null);
  const themeRef = useRef(theme);
  const syncRef = useRef(sync);
  const propsRef = useRef(props);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    propsRef.current = props;
    syncRef.current = sync;
  });

  // Create the chart once and wire it to the feed and the split-screen link.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid }, fontSize: 12 },
      crosshair: { mode: CrosshairMode.Normal },
      timeScale: { timeVisible: true, secondsVisible: false, rightOffset: 5 },
    });
    const candles = chart.addSeries(CandlestickSeries);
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
      () => INTERVAL_SECONDS[feed.interval],
      {
        onCommit: (ds) => propsRef.current.onDrawingsChange(ds),
        onSelect: setSelectedId,
        onToolDone: () => propsRef.current.onToolDone(),
      },
    );
    candles.attachPrimitive(layer);

    chartRef.current = chart;
    candlesRef.current = candles;
    volumeRef.current = volume;
    layerRef.current = layer;

    const toVolume = (c: Candle) => ({
      time: c.time as UTCTimestamp,
      value: c.volume,
      color: `${c.close >= c.open ? themeRef.current.upColor : themeRef.current.downColor}80`,
    });

    const stopFeed = feed.listen((e) => {
      if (e.type === "reset") {
        chart.applyOptions({ timeScale: { secondsVisible: secondsOf(feed.interval) !== null } });
        candles.setData(feed.data.map((c) => ({ ...c, time: c.time as UTCTimestamp })));
        volume.setData(feed.data.map(toVolume));
        const range = initialRange(feed.data.length);
        if (range) chart.timeScale().setVisibleLogicalRange(range);
        layer.redraw();
        propsRef.current.onLastPrice?.(feed.data.at(-1) ?? null);
      } else {
        for (const c of e.candles) {
          candles.update({ ...c, time: c.time as UTCTimestamp });
          volume.update(toVolume(c));
        }
        propsRef.current.onLastPrice?.(e.candles.at(-1) ?? null);
      }
    });

    // Split-screen sync: scroll/zoom and crosshair.
    const onRange = (r: { from: number; to: number } | null) => {
      if (r && syncRef.current) link.publishRange(r, chart);
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);
    const stopRange = link.onRange((r, source) => {
      if (source === chart || !syncRef.current) return;
      const cur = chart.timeScale().getVisibleLogicalRange();
      if (!cur || !rangesEqual(cur, r)) chart.timeScale().setVisibleLogicalRange(r);
    });
    chart.subscribeCrosshairMove((param) => {
      if (!param.sourceEvent) return;
      link.publishHover(typeof param.time === "number" ? param.time : null, chart);
    });
    const stopHover = link.onHover((time, source) => {
      if (source === chart) return;
      const bar = time === null ? undefined : feed.data.find((c) => c.time === time);
      if (bar) chart.setCrosshairPosition(bar.close, bar.time as UTCTimestamp, candles);
      else chart.clearCrosshairPosition();
    });

    return () => {
      stopFeed();
      stopRange();
      stopHover();
      layer.destroy();
      chart.remove();
      chartRef.current = null;
      candlesRef.current = null;
      volumeRef.current = null;
      layerRef.current = null;
    };
  }, [feed, link]);

  // Colors, grid and candle style.
  useEffect(() => {
    themeRef.current = theme;
    const chart = chartRef.current;
    if (!chart) return;
    chart.applyOptions(chartOptions(theme));
    const clear = "rgba(0,0,0,0)";
    candlesRef.current?.applyOptions({
      upColor: theme.bodyVisible ? theme.upColor : clear,
      downColor: theme.bodyVisible ? theme.downColor : clear,
      borderVisible: theme.candleBorders,
      borderUpColor: theme.borderUpColor,
      borderDownColor: theme.borderDownColor,
      wickVisible: theme.wickVisible,
      wickUpColor: theme.wickUpColor,
      wickDownColor: theme.wickDownColor,
      priceLineVisible: theme.priceLine,
      lastValueVisible: theme.priceLine,
    });
    volumeRef.current?.applyOptions({ visible: theme.showVolume });
    volumeRef.current?.setData(
      feed.data.map((c) => ({
        time: c.time as UTCTimestamp,
        value: c.volume,
        color: `${c.close >= c.open ? theme.upColor : theme.downColor}80`,
      })),
    );
  }, [theme, feed]);

  // Drawings and the active tool.
  useEffect(() => {
    layerRef.current?.setDrawings(drawings);
  }, [drawings]);

  useEffect(() => {
    layerRef.current?.setTool(tool, toolStyle);
  }, [tool, toolStyle]);

  useEffect(() => {
    if (layerRef.current) layerRef.current.stayInDrawingMode = stayInDrawingMode;
  }, [stayInDrawingMode]);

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
        />
      )}

      {notice && (
        <div
          className={`absolute inset-x-0 top-12 z-10 mx-auto w-fit max-w-md rounded px-3 py-2 text-center text-sm ${
            notice.kind === "error"
              ? "bg-red-900/80 text-red-100"
              : "border border-[var(--border)] bg-[var(--panel)] text-[var(--text)]"
          }`}
        >
          {notice.text}
        </div>
      )}
    </div>
  );
}
