"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PriceChart } from "@/components/chart/PriceChart";
import type { TradeLine, TradeLineEvents } from "@/components/chart/TradeLines";
import type { SessionFeed } from "@/lib/backtest/runner";
import type { DrawStyle, DrawTool, Drawing, MagnetMode } from "@/lib/drawings";
import { formatPrice } from "@/lib/format";
import { INSTRUMENT_GROUPS, INSTRUMENTS, instrument } from "@/lib/market/instruments";
import type { ChartCell as Cell } from "@/lib/layout";
import type { ChartLink } from "@/lib/market/feed";
import { intervalLabel, type Candle } from "@/lib/market/types";
import type { Theme } from "@/lib/settings";

type Props = {
  cell: Cell;
  feed: SessionFeed;
  active: boolean;
  /** More than one chart on screen: outline the active one. */
  multi: boolean;
  onActivate: () => void;
  onSymbol: (symbol: string) => void;
  theme: Theme;
  link: ChartLink;
  crossLink: ChartLink;
  crossSync: boolean;
  timeSync: boolean;
  sync: boolean;
  drawings: Drawing[];
  onDrawingsChange: (ds: Drawing[]) => void;
  tool: DrawTool | null;
  toolStyle: DrawStyle | null;
  stayInDrawingMode: boolean;
  magnet: MagnetMode;
  onToolDone: () => void;
  onToolStyleChange: (tool: DrawTool, style: DrawStyle) => void;
  tradeLines: TradeLine[];
  tradeLineEvents: TradeLineEvents;
  onContextMenu: (price: number, x: number, y: number) => void;
  onPositionOrder: (d: Drawing) => void;
  /** Quick market orders with the ticket's size, stop and target. */
  onQuickTrade: (side: "buy" | "sell") => void;
  quickSize: string;
  lastPrice: number | undefined;
};

/** One chart in the grid: symbol picker, OHLC legend and quick buy/sell. */
export function ChartCell(p: Props) {
  const [bar, setBar] = useState<Candle | null>(null);
  const [picking, setPicking] = useState(false);
  const change = bar ? bar.close - bar.open : 0;
  const notice = useSyncExternalStore(
    (fn) => p.feed.onNotice(fn),
    () => p.feed.notice,
    () => null,
  );
  const inst = instrument(p.cell.symbol);

  return (
    <div
      onMouseDownCapture={p.onActivate}
      className={`relative min-h-0 min-w-0 ${p.multi ? "border border-[var(--border)]" : ""} ${
        p.multi && p.active ? "!border-[var(--accent)]" : ""
      }`}
    >
      <div className="absolute left-3 top-2 z-10 flex flex-col items-start gap-1.5 text-sm">
        <div className="flex items-baseline gap-3">
          <button
            onClick={() => setPicking((v) => !v)}
            title="Change symbol"
            className="rounded px-1 font-semibold hover:bg-[var(--hover)]"
          >
            {p.cell.symbol} <span className="text-[10px] text-[var(--muted)]">▾</span>
          </button>
          <span className="pointer-events-none text-[var(--muted)]">
            {intervalLabel(p.cell.interval)} · {inst.name}
          </span>
          {bar && (
            <span className="pointer-events-none tabular-nums text-[var(--muted)]">
              O {formatPrice(bar.open, p.cell.symbol)} H {formatPrice(bar.high, p.cell.symbol)} L{" "}
              {formatPrice(bar.low, p.cell.symbol)} C{" "}
              <span style={{ color: change >= 0 ? "var(--up)" : "var(--down)" }}>
                {formatPrice(bar.close, p.cell.symbol)}
              </span>
            </span>
          )}
        </div>
        <QuickTrade price={p.lastPrice} symbol={p.cell.symbol} size={p.quickSize} onTrade={p.onQuickTrade} />
        {picking && (
          <SymbolMenu
            current={p.cell.symbol}
            onPick={(s) => {
              setPicking(false);
              if (s !== p.cell.symbol) p.onSymbol(s);
            }}
            onClose={() => setPicking(false)}
          />
        )}
      </div>
      <PriceChart
        feed={p.feed}
        link={p.link}
        linked={p.active}
        crossLink={p.crossLink}
        crossSync={p.crossSync && p.multi}
        timeSync={p.timeSync && p.multi}
        sync={p.sync}
        notice={notice}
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
        tradeLines={p.tradeLines}
        tradeLineEvents={p.tradeLineEvents}
        onContextMenu={p.onContextMenu}
        onPositionOrder={p.onPositionOrder}
      />
    </div>
  );
}

function QuickTrade({
  price,
  symbol,
  size,
  onTrade,
}: {
  price: number | undefined;
  symbol: string;
  size: string;
  onTrade: (side: "buy" | "sell") => void;
}) {
  const px = price === undefined ? "—" : formatPrice(price, symbol);
  return (
    <div className="flex h-8 overflow-hidden rounded text-xs shadow">
      <button
        onClick={() => onTrade("sell")}
        title="Sell at market with the order ticket's size, stop and target (Alt+Shift+Q)"
        className="flex flex-col items-start justify-center bg-[#f23645] px-2.5 leading-tight text-white hover:brightness-110"
      >
        <span className="font-semibold tabular-nums">{px}</span>
        <span className="text-[10px] opacity-80">SELL</span>
      </button>
      <span className="flex min-w-9 items-center justify-center bg-[var(--panel)] px-2 tabular-nums" title="Size from the order ticket">
        {size}
      </span>
      <button
        onClick={() => onTrade("buy")}
        title="Buy at market with the order ticket's size, stop and target (Alt+Q)"
        className="flex flex-col items-end justify-center bg-[#2962ff] px-2.5 leading-tight text-white hover:brightness-110"
      >
        <span className="font-semibold tabular-nums">{px}</span>
        <span className="text-[10px] opacity-80">BUY</span>
      </button>
    </div>
  );
}

export function SymbolMenu({
  current,
  onPick,
  onClose,
}: {
  current: string;
  onPick: (s: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [custom, setCustom] = useState("");
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [onClose]);
  return (
    <div
      ref={ref}
      className="absolute left-0 top-7 z-30 max-h-[70vh] w-72 overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--panel)] py-1 shadow-2xl"
    >
      {INSTRUMENT_GROUPS.map((g) => (
        <div key={g}>
          <div className="px-3 pb-1 pt-2 text-[11px] uppercase tracking-wide text-[var(--muted)]">{g}</div>
          {INSTRUMENTS.filter((i) => i.group === g).map((i) => (
            <button
              key={i.symbol}
              onClick={() => onPick(i.symbol)}
              className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-sm hover:bg-[var(--hover)] ${
                i.symbol === current ? "text-[var(--accent)]" : ""
              }`}
            >
              <span className="font-medium">{i.symbol}</span>
              <span className="text-xs text-[var(--muted)]">{i.name}</span>
            </button>
          ))}
        </div>
      ))}
      <form
        className="border-t border-[var(--border)] p-2"
        onSubmit={(e) => {
          e.preventDefault();
          const s = custom.trim().toUpperCase();
          if (s) onPick(s);
        }}
      >
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="Other crypto pair, e.g. ADAUSDT"
          className="w-full rounded bg-[var(--hover)] px-2 py-1 text-sm uppercase outline-none ring-[var(--accent)] focus:ring-1"
        />
      </form>
    </div>
  );
}
