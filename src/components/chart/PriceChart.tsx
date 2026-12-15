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
import { binance } from "@/lib/market/binance";
import type { Candle, Interval } from "@/lib/market/types";

const UP = "#26a69a";
const DOWN = "#ef5350";

type Props = {
  symbol: string;
  interval: Interval;
  onLastPrice?: (c: Candle) => void;
};

export function PriceChart({ symbol, interval, onLastPrice }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candlesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const onLastPriceRef = useRef(onLastPrice);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onLastPriceRef.current = onLastPrice;
  }, [onLastPrice]);

  // Create the chart once.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "#0b0e14" },
        textColor: "#b2b5be",
        fontSize: 12,
      },
      grid: {
        vertLines: { color: "#1b1f2a" },
        horzLines: { color: "#1b1f2a" },
      },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: "#2a2e39" },
      timeScale: { borderColor: "#2a2e39", timeVisible: true, secondsVisible: false },
    });

    const candles = chart.addSeries(CandlestickSeries, {
      upColor: UP,
      downColor: DOWN,
      borderUpColor: UP,
      borderDownColor: DOWN,
      wickUpColor: UP,
      wickDownColor: DOWN,
    });

    const volume = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "",
    });
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });

    chartRef.current = chart;
    candlesRef.current = candles;
    volumeRef.current = volume;

    return () => {
      chart.remove();
      chartRef.current = null;
      candlesRef.current = null;
      volumeRef.current = null;
    };
  }, []);

  // Load history and stream live bars whenever symbol/interval changes.
  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    const toVolume = (c: Candle) => ({
      time: c.time as UTCTimestamp,
      value: c.volume,
      color: c.close >= c.open ? `${UP}80` : `${DOWN}80`,
    });

    binance
      .getCandles(symbol, interval)
      .then((data) => {
        if (cancelled) return;
        setError(null);
        candlesRef.current?.setData(data.map((c) => ({ ...c, time: c.time as UTCTimestamp })));
        volumeRef.current?.setData(data.map(toVolume));
        chartRef.current?.timeScale().fitContent();
        const last = data.at(-1);
        if (last) onLastPriceRef.current?.(last);

        unsubscribe = binance.subscribe(symbol, interval, (c) => {
          candlesRef.current?.update({ ...c, time: c.time as UTCTimestamp });
          volumeRef.current?.update(toVolume(c));
          onLastPriceRef.current?.(c);
        });
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [symbol, interval]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="absolute inset-0" />
      {error && (
        <div className="absolute inset-x-0 top-4 mx-auto w-fit rounded bg-red-900/80 px-3 py-2 text-sm text-red-100">
          Could not load {symbol}: {error}
        </div>
      )}
    </div>
  );
}
