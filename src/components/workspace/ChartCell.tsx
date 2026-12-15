"use client";

import { useState } from "react";
import { PriceChart } from "@/components/chart/PriceChart";
import type { DrawStyle, DrawTool, Drawing, MagnetMode } from "@/lib/drawings";
import type { ChartCell as Cell } from "@/lib/layout";
import { providerFor } from "@/lib/market";
import type { BarFeed, ChartLink, FeedNotice } from "@/lib/market/feed";
import { intervalLabel, type Candle } from "@/lib/market/types";
import type { Theme } from "@/lib/settings";
import { formatPrice } from "./Watchlist";

type Props = {
  cell: Cell;
  feed: BarFeed;
  notice: FeedNotice;
  active: boolean;
  /** More than one chart on screen: outline the active one. */
  multi: boolean;
  onActivate: () => void;
  theme: Theme;
  link: ChartLink;
  crossLink: ChartLink;
  crossSync: boolean;
  sync: boolean;
  drawings: Drawing[];
  onDrawingsChange: (ds: Drawing[]) => void;
  tool: DrawTool | null;
  toolStyle: DrawStyle | null;
  stayInDrawingMode: boolean;
  magnet: MagnetMode;
  onToolDone: () => void;
  onToolStyleChange: (tool: DrawTool, style: DrawStyle) => void;
  alertPrices: number[];
  onAlertForDrawing: (drawingId: string) => void;
  onPickTime: ((time: number) => void) | null;
  /** Shown over the chart (bar replay controls). */
  overlay?: React.ReactNode;
};

/** One chart in the grid, with its symbol / OHLC legend. */
export function ChartCell(p: Props) {
  const [bar, setBar] = useState<Candle | null>(null);
  const change = bar ? bar.close - bar.open : 0;

  return (
    <div
      onMouseDownCapture={p.onActivate}
      className={`relative min-h-0 min-w-0 ${p.multi ? "border border-[var(--border)]" : ""} ${
        p.multi && p.active ? "!border-[var(--accent)]" : ""
      }`}
    >
      <div className="pointer-events-none absolute left-3 top-2 z-10 flex items-baseline gap-3 text-sm">
        <span className="font-semibold">{p.cell.symbol}</span>
        <span className="text-[var(--muted)]">
          {intervalLabel(p.cell.interval)} · {providerFor(p.cell.symbol).label}
        </span>
        {!p.feed.live && <span className="rounded bg-[var(--accent)] px-1.5 text-xs text-white">Replay</span>}
        {bar && (
          <span className="tabular-nums text-[var(--muted)]">
            O {formatPrice(bar.open)} H {formatPrice(bar.high)} L {formatPrice(bar.low)} C{" "}
            <span style={{ color: change >= 0 ? "var(--up)" : "var(--down)" }}>{formatPrice(bar.close)}</span>
          </span>
        )}
      </div>
      <PriceChart
        feed={p.feed}
        link={p.link}
        linked={p.active}
        crossLink={p.crossLink}
        crossSync={p.crossSync && p.multi}
        sync={p.sync}
        notice={p.notice}
        theme={p.theme}
        chartType={p.cell.chartType}
        drawings={p.drawings}
        onDrawingsChange={p.onDrawingsChange}
        tool={p.tool}
        toolStyle={p.toolStyle}
        stayInDrawingMode={p.stayInDrawingMode}
        magnet={p.magnet}
        onToolDone={p.onToolDone}
        onToolStyleChange={p.onToolStyleChange}
        onBar={setBar}
        alertPrices={p.alertPrices}
        onAlertForDrawing={p.onAlertForDrawing}
        onPickTime={p.onPickTime}
      />
      {p.overlay}
    </div>
  );
}
