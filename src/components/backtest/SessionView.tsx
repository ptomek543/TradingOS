"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { UserMenu } from "@/components/auth/UserMenu";
import { StochChart } from "@/components/chart/StochChart";
import type { TradeLine, TradeLineEvents } from "@/components/chart/TradeLines";
import { ChartCell } from "@/components/workspace/ChartCell";
import { ChartTypeMenu, IntervalPicker, LayoutMenu, StochMenu } from "@/components/workspace/Menus";
import { SettingsDialog } from "@/components/workspace/SettingsDialog";
import { StochDialog } from "@/components/workspace/StochDialog";
import { SyncStatus } from "@/components/workspace/SyncStatus";
import type { SyncStatus as SyncState } from "@/lib/sync";
import { ToolBar } from "@/components/workspace/ToolBar";
import { openPnl, type Ledger, type OrderRequest } from "@/lib/backtest/engine";
import { Runner } from "@/lib/backtest/runner";
import type { Session } from "@/lib/backtest/session";
import { DEFAULT_TOOL_STYLES, type DrawStyle, type DrawTool, type Drawing, type MagnetMode } from "@/lib/drawings";
import { formatPrice, money, qtyText } from "@/lib/format";
import { GRIDS, newLayoutId, setGrid, type ChartCell as Cell, type GridKind, type Layout, type SavedLayout } from "@/lib/layout";
import { ChartLink } from "@/lib/market/feed";
import { dataSymbol, instrument, roundToTick } from "@/lib/market/instruments";
import { DEFAULT_FAVORITE_INTERVALS, intervalSeconds, type Interval } from "@/lib/market/types";
import { MAX_STOCHS, defaultStoch, presetStochs, usePersistentState, type StochConfig, type Theme } from "@/lib/settings";
import { AccountPanel } from "./AccountPanel";
import { PositionPopup, defaultRisk, type RiskSetting } from "./PositionPopup";
import { ReplayControls, nextNyTime, nextSessionOpen } from "./ReplayControls";
import { Celebration } from "./Celebration";
import { StatBoxes } from "./StatBoxes";
import { TradesPanel } from "./TradesPanel";

const NO_DRAWINGS: Drawing[] = [];
const NY = "America/New_York";
const emptyToolStyles = (): Partial<Record<DrawTool, DrawStyle>> => ({});
const emptyPicks = (): Record<string, DrawTool> => ({});
const defaultSplit = () => ({ width: 420, sync: true });
const defaultFavorites = () => DEFAULT_FAVORITE_INTERVALS;
const noLayouts = (): SavedLayout[] => [];
const magnetOff = (): MagnetMode => "off";
const no = () => false;
const defaultPanels = () => ({ bottom: 220, bottomOpen: true });
type UndoHistory = { undo: Drawing[][]; redo: Drawing[][] };

const COALESCE_MS = 400;
const MAX_UNDO = 100;

const GRID_CLASS: Record<GridKind, string> = {
  "1": "grid-cols-1 grid-rows-1",
  "2v": "grid-cols-2 grid-rows-1",
  "2h": "grid-cols-1 grid-rows-2",
  "3v": "grid-cols-3 grid-rows-1",
  "3": "grid-cols-2 grid-rows-2 [&>*:first-child]:row-span-2",
  "4": "grid-cols-2 grid-rows-2",
};

const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
};

type Props = {
  session: Session;
  onSave: (s: Session) => void;
  onExit: () => void;
  theme: Theme;
  onTheme: (t: Theme) => void;
  syncStatus: SyncState;
};

/** A running backtest: synced charts on one replay clock, orders from long/short drawings, and the journal. */
export function SessionView({ session: initial, onSave, onExit, theme, onTheme, syncStatus }: Props) {
  const [runner] = useState(() => new Runner(initial, onSave));
  useEffect(() => {
    runner.start();
    return () => runner.dispose();
  }, [runner]);
  useSyncExternalStore(runner.subscribe, runner.getVersion, runner.getVersion);

  const session = runner.session;
  const ledger = runner.ledger;
  const rules = runner.rules;
  const layout = session.layout;
  const activeCell = layout.cells[Math.min(layout.active, layout.cells.length - 1)];
  const symbol = activeCell.symbol;

  const [toolStyles, setToolStyles] = usePersistentState("tos.toolStyles.v1", emptyToolStyles);
  const [groupPicks, setGroupPicks] = usePersistentState("tos.toolGroups.v1", emptyPicks);
  const [stayInDrawingMode, setStayInDrawingMode] = usePersistentState("tos.stayDrawing.v1", no);
  const [magnet, setMagnet] = usePersistentState("tos.magnet.v1", magnetOff);
  const [split, setSplit] = usePersistentState("tos.split.v1", defaultSplit);
  const [favorites, setFavorites] = usePersistentState("tos.intervals.v2", defaultFavorites);
  const [savedLayouts, setSavedLayouts] = usePersistentState("tos.savedLayouts.v1", noLayouts);
  const [risk, setRisk] = usePersistentState<RiskSetting>("tos.risk.v1", defaultRisk);
  const [panels, setPanels] = usePersistentState("tos.panels.v2", defaultPanels);
  const [accountOpen, setAccountOpen] = useState(false);

  const [tool, setTool] = useState<DrawTool | null>(null);
  const [editing, setEditing] = useState<StochConfig | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [undo, setUndo] = useState<Record<string, UndoHistory>>({});
  const [toast, setToast] = useState<{ text: string; kind: "ok" | "err"; id: number } | null>(null);
  const [popup, setPopup] = useState<{ drawing: Drawing; symbol: string; x: number; y: number } | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);

  const [link] = useState(() => new ChartLink());
  const [crossLink] = useState(() => new ChartLink());
  const lastEdit = useRef<{ symbol: string; at: number } | null>(null);
  const splitRef = useRef<HTMLDivElement>(null);

  const closePopup = useCallback(() => setPopup(null), []);
  const flash = useCallback((text: string, kind: "ok" | "err" = "err") => setToast({ text, kind, id: Date.now() }), []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // --- Layout ----------------------------------------------------------------
  const setLayout = (fn: (l: Layout) => Layout) => runner.update({ layout: fn(runner.session.layout) });
  const updateCell = (i: number, patch: Partial<Cell>) =>
    setLayout((l) => ({
      ...l,
      cells: l.cells.map((c, j) =>
        j === i ? { ...c, ...patch } : patch.interval && l.intervalSync ? { ...c, interval: patch.interval } : c,
      ),
    }));
  const updateActive = (patch: Partial<Cell>) => updateCell(layout.active, patch);
  const activate = (i: number) => i !== layout.active && setLayout((l) => ({ ...l, active: i }));

  // --- Stochastics (optional) ------------------------------------------------
  const stochs = session.stochs;
  const setStochs = (fn: (s: StochConfig[]) => StochConfig[]) => runner.update({ stochs: fn(runner.session.stochs) });
  const editStoch = (id: string) => setEditing(stochs.find((s) => s.id === id) ?? null);
  const removeStoch = (id: string) => setStochs((all) => all.filter((s) => s.id !== id));

  // --- Drawings, undo / redo -------------------------------------------------
  const drawingsOf = (sym: string) => session.drawings?.[sym] ?? NO_DRAWINGS;
  const drawings = drawingsOf(symbol);
  const writeDrawings = (sym: string, next: Drawing[]) =>
    runner.update({ drawings: { ...runner.session.drawings, [sym]: next } });
  const saveDrawings = (sym: string, next: Drawing[]) => {
    const prev = drawingsOf(sym);
    const now = Date.now();
    const coalesce = lastEdit.current?.symbol === sym && now - lastEdit.current.at < COALESCE_MS;
    lastEdit.current = { symbol: sym, at: now };
    setUndo((h) => {
      const cur = h[sym] ?? { undo: [], redo: [] };
      const u = coalesce && cur.undo.length ? cur.undo : [...cur.undo, prev].slice(-MAX_UNDO);
      return { ...h, [sym]: { undo: u, redo: [] } };
    });
    writeDrawings(sym, next);
  };
  const undoRedo = (dir: "undo" | "redo") => {
    const h = undo[symbol];
    const from = dir === "undo" ? h?.undo : h?.redo;
    if (!from?.length) return;
    const target = from[from.length - 1];
    lastEdit.current = null;
    setUndo((all) => {
      const cur = all[symbol] ?? { undo: [], redo: [] };
      return dir === "undo"
        ? { ...all, [symbol]: { undo: cur.undo.slice(0, -1), redo: [...cur.redo, drawings] } }
        : { ...all, [symbol]: { undo: [...cur.undo, drawings], redo: cur.redo.slice(0, -1) } };
    });
    writeDrawings(symbol, target);
  };
  const toolStyle = useMemo(() => (tool ? { ...DEFAULT_TOOL_STYLES[tool], ...toolStyles[tool] } : null), [tool, toolStyles]);
  const toolDone = useCallback(() => setTool(null), []);
  const rememberToolStyle = useCallback(
    (t: DrawTool, style: DrawStyle) => setToolStyles((m) => ({ ...m, [t]: style })),
    [setToolStyles],
  );

  // --- Orders ----------------------------------------------------------------
  const price = (sym: string) => ledger.lastPrice[sym];
  const place = (req: OrderRequest, drawing: Drawing, chartSymbol: string) => {
    const err = runner.placeOrder(req);
    if (err) return flash(err);
    setPopup(null);
    // The trade's own lines replace the drawing.
    writeDrawings(chartSymbol, drawingsOf(chartSymbol).filter((d) => d.id !== drawing.id));
    flash(
      `${req.side === "buy" ? "Bought" : "Sold"} ${qtyText(req.qty)} ${req.symbol.replace("1!", "")}${
        req.type === "market" ? "" : ` · ${req.type} @ ${formatPrice(req.price!, req.symbol)}`
      }`,
      "ok",
    );
  };

  // Trade and order lines on each symbol's chart.
  const linesFor = (sym: string): TradeLine[] => {
    const fmt = (p: number) => formatPrice(p, sym);
    const out: TradeLine[] = [];
    // Micros are drawn on their mini's chart (same prices).
    const here = (s: string) => dataSymbol(s) === dataSymbol(sym);
    for (const t of ledger.open) {
      if (!here(t.symbol)) continue;
      const inst = instrument(t.symbol);
      const last = price(t.symbol);
      const unit = t.symbol !== sym ? ` ${t.symbol.replace("1!", "")}` : "";
      const pnl = last === undefined ? 0 : openPnl(t, last) - t.commission;
      const dir = t.side === "buy" ? "Long" : "Short";
      out.push({
        key: `${t.id}`,
        ref: t.id,
        kind: "entry",
        price: t.entry,
        color: pnl >= 0 ? "#30d158" : "#ff453a",
        label: `${dir} ${qtyText(t.qty)}${unit} · ${money(pnl, true)}`,
        closable: true,
        addStop: t.sl === undefined,
        addTarget: t.tp === undefined,
      });
      const at = (p: number) => (p - t.entry) * (t.side === "buy" ? 1 : -1) * t.qty * inst.pointValue;
      if (t.sl !== undefined)
        out.push({ key: `${t.id}:sl`, ref: t.id, kind: "sl", price: t.sl, color: "#ff453a", label: `SL ${fmt(t.sl)} · ${money(at(t.sl), true)}`, draggable: true, closable: true, dashed: true });
      if (t.tp !== undefined)
        out.push({ key: `${t.id}:tp`, ref: t.id, kind: "tp", price: t.tp, color: "#30d158", label: `TP ${fmt(t.tp)} · ${money(at(t.tp), true)}`, draggable: true, closable: true, dashed: true });
    }
    for (const o of ledger.orders) {
      if (!here(o.symbol)) continue;
      out.push({
        key: o.id,
        ref: o.id,
        kind: "order",
        price: o.price,
        color: o.side === "buy" ? "#2962ff" : "#f7525f",
        label: `${o.side === "buy" ? "Buy" : "Sell"} ${o.type} ${qtyText(o.qty)}${o.symbol !== sym ? ` ${o.symbol.replace("1!", "")}` : ""} @ ${fmt(o.price)}`,
        draggable: true,
        closable: true,
        dashed: true,
      });
      if (o.sl !== undefined)
        out.push({ key: `${o.id}:sl`, ref: o.id, kind: "sl", price: o.sl, color: "#ff453a99", label: `SL ${fmt(o.sl)}`, draggable: true, dashed: true });
      if (o.tp !== undefined)
        out.push({ key: `${o.id}:tp`, ref: o.id, kind: "tp", price: o.tp, color: "#30d15899", label: `TP ${fmt(o.tp)}`, draggable: true, dashed: true });
    }
    return out;
  };

  const lineEvents: TradeLineEvents = {
    onDrag: (line, kind, p) => {
      const trade = ledger.open.find((t) => t.id === line.ref);
      const order = ledger.orders.find((o) => o.id === line.ref);
      const sym = trade?.symbol ?? order?.symbol;
      if (!sym) return;
      const inst = instrument(sym);
      const px = roundToTick(inst, p);
      if (order && kind === "order") return runner.modifyOrder(order.id, { price: px });
      const side = trade?.side ?? order!.side;
      const ref = trade ? (price(sym) ?? trade.entry) : order!.price;
      const long = side === "buy";
      if (kind === "sl" && (long ? px >= ref : px <= ref))
        return flash(`A stop loss on a ${long ? "long" : "short"} goes ${long ? "below" : "above"} the ${trade ? "price" : "order"}.`);
      if (kind === "tp" && (long ? px <= ref : px >= ref))
        return flash(`A take profit on a ${long ? "long" : "short"} goes ${long ? "above" : "below"} the ${trade ? "price" : "order"}.`);
      if (kind !== "sl" && kind !== "tp") return;
      if (trade) runner.modifyTrade(trade.id, { [kind]: px });
      else runner.modifyOrder(order!.id, { [kind]: px });
    },
    onClose: (line) => {
      if (line.kind === "entry") runner.closeTrade(line.ref);
      else if (line.kind === "order") runner.cancelOrder(line.ref);
      else if (ledger.open.some((t) => t.id === line.ref)) runner.modifyTrade(line.ref, { [line.kind]: undefined });
      else runner.modifyOrder(line.ref, { [line.kind]: undefined });
    },
    preview: (line, kind, p) => {
      const trade = ledger.open.find((t) => t.id === line.ref);
      const order = ledger.orders.find((o) => o.id === line.ref);
      const sym = trade?.symbol ?? order?.symbol ?? symbol;
      const inst = instrument(sym);
      const px = roundToTick(inst, p);
      const entry = trade?.entry ?? order?.price ?? px;
      const qty = trade?.qty ?? order?.qty ?? 0;
      const dir = (trade?.side ?? order?.side) === "sell" ? -1 : 1;
      const label = kind === "sl" ? "SL" : kind === "tp" ? "TP" : "Order";
      const usd = kind === "order" ? "" : ` · ${money((px - entry) * dir * qty * inst.pointValue, true)}`;
      return `${label} ${formatPrice(px, sym)}${usd}`;
    },
  };

  // --- Replay ----------------------------------------------------------------
  const playPause = () => (runner.state.playing ? runner.pause() : runner.play());
  const step = () => {
    runner.pause();
    void runner.advance();
  };
  const speeds = [1, 2, 4, 8, 16, 32, 64, 128];
  const changeSpeed = (dir: 1 | -1) => {
    const i = speeds.indexOf(session.speed);
    runner.setSpeed(speeds[Math.min(speeds.length - 1, Math.max(0, (i < 0 ? 2 : i) + dir))]);
  };
  const autoStep = Math.min(...layout.cells.map((c) => intervalSeconds(c.interval)));

  // --- Keyboard shortcuts ----------------------------------------------------
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keys.current = (e) => {
      if (isTyping(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const go = (fn: () => void) => {
        e.preventDefault();
        fn();
      };
      if (mod && k === "z" && !e.shiftKey) go(() => undoRedo("undo"));
      else if (mod && (k === "y" || (k === "z" && e.shiftKey))) go(() => undoRedo("redo"));
      else if ((e.code === "Space" && !mod) || (e.altKey && e.code === "Digit1")) go(playPause);
      else if ((mod && e.code === "Space") || (e.key === "ArrowRight" && !mod && !e.altKey)) go(step);
      else if (e.altKey && e.code === "Digit2") go(() => changeSpeed(-1));
      else if (e.altKey && e.code === "Digit3") go(() => changeSpeed(1));
      else if (e.shiftKey && e.code === "KeyY") go(() => void runner.jumpTo(nextSessionOpen(runner.now)));
      else if (e.shiftKey && e.code === "KeyN") go(() => void runner.jumpTo(nextNyTime(runner.now, 9, 30)));
      else if (e.key === "Tab") go(() => setAccountOpen((o) => !o));
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // --- Split between the charts and the Stochastics --------------------------
  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const box = splitRef.current?.getBoundingClientRect();
    if (!box) return;
    let width = split.width;
    const move = (ev: MouseEvent) => {
      width = Math.round(Math.min(box.width - 250, Math.max(180, box.right - ev.clientX)));
      setDragWidth(width);
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      setSplit((s) => ({ ...s, width }));
      setDragWidth(null);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  const multi = layout.cells.length > 1;
  const h = undo[symbol];
  const statusKey = ledger.status === "active" ? null : `${ledger.status}:${ledger.statusText}`;
  // A passed evaluation celebrates and moves on to the funded account.
  const canFund = ledger.status === "passed" && session.account.stage === "evaluation" && session.account.plan !== "direct" && session.account.plan !== "custom";

  return (
    <div className="flex h-screen flex-col bg-[var(--bg)] text-[var(--text)]">
      {/* Top bar */}
      <header className="glass relative z-20 flex h-14 shrink-0 items-center gap-2 border-b border-[var(--border)] px-3 [&_*]:whitespace-nowrap">
        <button
          onClick={onExit}
          title="Back to your sessions"
          className="flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-sm text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--text)]"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M9 2L4 7l5 5" />
          </svg>
          <span className="max-w-36 truncate font-semibold text-[var(--text)]">{session.name}</span>
        </button>

        <div className="flex items-center gap-1 rounded-xl bg-[var(--bg)] px-1">
          <IntervalPicker
            value={activeCell.interval}
            favorites={favorites}
            onChange={(interval: Interval) => updateActive({ interval })}
            onFavoritesChange={setFavorites}
          />
          <ChartTypeMenu value={activeCell.chartType} onChange={(chartType) => updateActive({ chartType })} />
          <StochMenu
            stochs={stochs}
            onAdd={() => setStochs((all) => (all.length < MAX_STOCHS ? [...all, defaultStoch()] : all))}
            onLoadPreset={() => setStochs(() => presetStochs())}
            onEdit={editStoch}
            onRemove={removeStoch}
          />
        </div>

        <ReplayControls
          now={session.now}
          state={runner.state}
          speed={session.speed}
          step={session.step}
          autoStep={autoStep}
          timeZone={NY}
          onPlay={() => runner.play()}
          onPause={() => runner.pause()}
          onStep={step}
          onSpeed={(s) => runner.setSpeed(s)}
          onStepSize={(s) => runner.setStep(s)}
          onJump={(t) => void runner.jumpTo(t)}
        />

        <div className="mx-auto">
          <StatBoxes ledger={ledger} rules={rules} onClick={() => setAccountOpen((o) => !o)} />
        </div>

        <div className="flex items-center gap-1">
          <LayoutMenu
            grid={layout.grid}
            crosshairSync={layout.crosshairSync}
            intervalSync={layout.intervalSync ?? true}
            timeSync={layout.timeSync ?? true}
            saved={savedLayouts}
            onGrid={(g) => setLayout((l) => setGrid(l, g))}
            onCrosshairSync={(crosshairSync) => setLayout((l) => ({ ...l, crosshairSync }))}
            onIntervalSync={(intervalSync) =>
              setLayout((l) => ({
                ...l,
                intervalSync,
                cells: intervalSync ? l.cells.map((c) => ({ ...c, interval: l.cells[l.active].interval })) : l.cells,
              }))
            }
            onTimeSync={(timeSync) => setLayout((l) => ({ ...l, timeSync }))}
            onSave={(name) =>
              setSavedLayouts((all) => {
                const existing = all.find((l) => l.name === name);
                const entry: SavedLayout = { id: existing?.id ?? newLayoutId(), name, savedAt: Date.now(), layout, stochs };
                return existing ? all.map((l) => (l.id === existing.id ? entry : l)) : [...all, entry];
              })
            }
            onLoad={(l) => {
              const grid = GRIDS.find((g) => g.value === l.layout?.grid);
              if (grid && l.layout.cells?.length === grid.count)
                runner.update({ layout: { ...l.layout, intervalSync: l.layout.intervalSync ?? true, timeSync: l.layout.timeSync ?? true }, stochs: l.stochs ?? stochs });
            }}
            onRename={(id, name) => setSavedLayouts((all) => all.map((l) => (l.id === id ? { ...l, name } : l)))}
            onDelete={(id) => setSavedLayouts((all) => all.filter((l) => l.id !== id))}
          />
          <button
            onClick={() => setSettingsOpen(true)}
            title="Colors & chart settings"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--text)]"
          >
            <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
              <circle cx="10" cy="10" r="2.6" />
              <path d="M10 1.8v2.4M10 15.8v2.4M1.8 10h2.4M15.8 10h2.4M4.2 4.2l1.7 1.7M14.1 14.1l1.7 1.7M4.2 15.8l1.7-1.7M14.1 5.9l1.7-1.7" strokeLinecap="round" />
            </svg>
          </button>
          <span className="hidden 2xl:block">
            <SyncStatus status={syncStatus} />
          </span>
          <UserMenu />
        </div>
      </header>

      <div className="flex min-h-0 flex-1 gap-2 p-2">
        <ToolBar
          tool={tool}
          onTool={setTool}
          toolStyles={toolStyles}
          groupPicks={groupPicks}
          onGroupPick={(g, t) => setGroupPicks((m) => ({ ...m, [g]: t }))}
          magnet={magnet}
          onMagnet={setMagnet}
          stayInDrawingMode={stayInDrawingMode}
          onStayInDrawingMode={setStayInDrawingMode}
          canUndo={!!h?.undo.length}
          canRedo={!!h?.redo.length}
          onUndo={() => undoRedo("undo")}
          onRedo={() => undoRedo("redo")}
          onClearDrawings={() =>
            drawings.length && confirm(`Remove all ${drawings.length} drawing(s) on ${symbol}?`) && saveDrawings(symbol, [])
          }
          symbol={symbol}
        />

        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div ref={splitRef} className="flex min-h-0 flex-1 gap-2">
            <main className={`grid min-w-0 flex-1 gap-2 ${GRID_CLASS[layout.grid]}`}>
              {layout.cells.map((cell, i) => (
                <ChartCell
                  key={cell.id}
                  cell={cell}
                  feed={runner.feedFor(cell.id, cell.symbol, cell.interval)}
                  active={i === layout.active}
                  multi={multi}
                  onActivate={() => activate(i)}
                  onSymbol={(s) => updateCell(i, { symbol: s })}
                  theme={theme}
                  link={link}
                  crossLink={crossLink}
                  crossSync={layout.crosshairSync}
                  timeSync={layout.timeSync ?? true}
                  sync={split.sync}
                  drawings={drawingsOf(cell.symbol)}
                  onDrawingsChange={(ds) => saveDrawings(cell.symbol, ds)}
                  tool={tool}
                  toolStyle={toolStyle}
                  stayInDrawingMode={stayInDrawingMode}
                  magnet={magnet}
                  onToolDone={toolDone}
                  onToolStyleChange={rememberToolStyle}
                  tradeLines={linesFor(cell.symbol)}
                  tradeLineEvents={lineEvents}
                  onPositionOrder={(drawing, x, y) => setPopup({ drawing, symbol: cell.symbol, x, y })}
                  lastPrice={price(cell.symbol)}
                />
              ))}
            </main>

            {stochs.length > 0 && (
              <>
                <div
                  onMouseDown={startResize}
                  title="Drag to resize"
                  className="-mx-1.5 w-1 shrink-0 cursor-col-resize rounded-full transition-colors hover:bg-[var(--muted)]"
                />
                <section className="card flex shrink-0 flex-col overflow-hidden" style={{ width: dragWidth ?? split.width }}>
                  <div className="flex h-7 shrink-0 items-center justify-between border-b border-[var(--border)] bg-[var(--panel)] px-2 text-xs">
                    <span className="font-medium">
                      Stochastics{multi ? <span className="text-[var(--muted)]"> · {symbol}</span> : null}
                    </span>
                    <label className="flex cursor-pointer items-center gap-1.5 text-[var(--muted)]" title="Scroll and zoom with the price chart">
                      <input
                        type="checkbox"
                        checked={split.sync}
                        onChange={(e) => setSplit((s) => ({ ...s, sync: e.target.checked }))}
                        className="accent-[var(--accent)]"
                      />
                      Sync time
                    </label>
                  </div>
                  <div className="relative min-h-0 flex-1">
                    <StochChart
                      feed={runner.feedFor(activeCell.id, activeCell.symbol, activeCell.interval)}
                      link={link}
                      sync={split.sync}
                      theme={theme}
                      stochs={stochs}
                      onEditStoch={editStoch}
                      onRemoveStoch={removeStoch}
                      onToggleStoch={(id) => setStochs((all) => all.map((s) => (s.id === id ? { ...s, hidden: !s.hidden } : s)))}
                    />
                  </div>
                </section>
              </>
            )}
          </div>

          {panels.bottomOpen ? (
            <>
              <BottomResizer height={panels.bottom} onHeight={(bottom) => setPanels((p) => ({ ...p, bottom }))} />
              <TradesPanel
                ledger={ledger}
                startBalance={rules.startBalance}
                timeZone={NY}
                height={panels.bottom}
                onCollapse={() => setPanels((p) => ({ ...p, bottomOpen: false }))}
                onClose={(id, share) => runner.closeTrade(id, share)}
                onCloseAll={() => runner.closeAll()}
                onBreakEven={(id) => runner.breakEven(id)}
                onCancel={(id) => runner.cancelOrder(id)}
                onCancelAll={() => runner.cancelAllOrders()}
                onNote={(id, note) => runner.setNote(id, note)}
                onSelectSymbol={(s) => {
                  const i = layout.cells.findIndex((c) => c.symbol === s);
                  if (i >= 0) activate(i);
                  else updateActive({ symbol: s });
                }}
              />
            </>
          ) : (
            <button
              onClick={() => setPanels((p) => ({ ...p, bottomOpen: true }))}
              className="card flex h-9 shrink-0 items-center gap-3 px-4 text-xs font-medium text-[var(--muted)] transition-colors hover:text-[var(--text)]"
            >
              ▴ Positions ({ledger.open.length}) · Orders ({ledger.orders.length}) · History ({ledger.closed.length})
            </button>
          )}
        </div>

        {accountOpen && (
          <aside className="card slide-in w-[320px] shrink-0 overflow-y-auto">
            <div className="flex items-center justify-between px-4 pt-3">
              <span className="text-sm font-bold">Account</span>
              <button
                onClick={() => setAccountOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]"
              >
                ✕
              </button>
            </div>
            <AccountPanel rules={rules} ledger={ledger} onPayout={(amount) => runner.takePayout(amount)} onRestart={() => restart(runner)} />
          </aside>
        )}
      </div>

      {popup && (
        <PositionPopup
          drawing={popup.drawing}
          symbol={popup.symbol}
          market={price(popup.symbol)}
          balance={ledger.balance}
          risk={risk}
          onRisk={setRisk}
          x={popup.x}
          y={popup.y}
          onPlace={(req) => place(req, popup.drawing, popup.symbol)}
          onClose={closePopup}
        />
      )}

      {toast && (
        <div
          key={toast.id}
          className="toast-in fixed bottom-8 left-1/2 z-50 flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--panel)] px-4 py-2 text-sm font-semibold shadow-[0_12px_40px_rgba(0,0,0,0.45)]"
        >
          <span className={`h-2 w-2 rounded-full ${toast.kind === "ok" ? "bg-[#30d158]" : "bg-[#ff453a]"}`} />
          {toast.text}
        </div>
      )}

      {statusKey && dismissed !== statusKey && canFund && (
        <Celebration
          ledger={ledger}
          title={rules.title}
          startBalance={rules.startBalance}
          onFunded={() => {
            setDismissed(statusKey);
            runner.goFunded();
            flash("You're funded. Good luck!", "ok");
          }}
          onClose={() => setDismissed(statusKey)}
        />
      )}
      {statusKey && dismissed !== statusKey && !canFund && (
        <StatusDialog
          ledger={ledger}
          onClose={() => setDismissed(statusKey)}
          onRestart={() => {
            setDismissed(statusKey);
            restart(runner);
          }}
          onStats={() => {
            setDismissed(statusKey);
            setPanels((p) => ({ ...p, bottomOpen: true }));
            setAccountOpen(true);
          }}
        />
      )}

      {editing && (
        <StochDialog
          initial={editing}
          onChange={(cfg) => setStochs((all) => all.map((s) => (s.id === cfg.id ? cfg : s)))}
          onClose={() => setEditing(null)}
        />
      )}
      {settingsOpen && <SettingsDialog initial={theme} onChange={onTheme} onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}

function restart(runner: Runner) {
  if (!confirm("Start this session over from its start date with a fresh account? Your trades in it will be cleared.")) return;
  void runner.restart();
}

function StatusDialog({
  ledger,
  onClose,
  onRestart,
  onStats,
}: {
  ledger: Ledger;
  onClose: () => void;
  onRestart: () => void;
  onStats: () => void;
}) {
  const passed = ledger.status === "passed";
  return (
    <div className="fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="pop-in w-[420px] rounded-3xl border border-[var(--border)] bg-[var(--panel)] p-7 text-center shadow-[0_30px_80px_rgba(0,0,0,0.6)]"
      >
        <div className="text-5xl">{passed ? "🏆" : "⛔"}</div>
        <h2 className="mt-3 text-xl font-bold">{passed ? "Evaluation passed" : "Account failed"}</h2>
        <p className="mt-2 text-sm text-[var(--muted)]">{ledger.statusText}</p>
        <div className="mt-5 flex justify-center gap-2">
          <button onClick={onStats} className="rounded-xl bg-[var(--hover)] px-4 py-2 text-sm font-semibold">
            View stats
          </button>
          <button onClick={onRestart} className="rounded-xl bg-[var(--text)] px-4 py-2 text-sm font-semibold text-[var(--bg)]">
            Retry from the start
          </button>
          {passed && (
            <button onClick={onClose} className="rounded-xl bg-[var(--hover)] px-4 py-2 text-sm font-semibold">
              Keep trading
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function BottomResizer({ height, onHeight }: { height: number; onHeight: (h: number) => void }) {
  const start = (e: React.MouseEvent) => {
    e.preventDefault();
    const y0 = e.clientY;
    let h = height;
    const move = (ev: MouseEvent) => {
      h = Math.round(Math.min(window.innerHeight * 0.7, Math.max(120, height + y0 - ev.clientY)));
      onHeight(h);
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };
  return <div onMouseDown={start} className="-my-1.5 h-1 shrink-0 cursor-row-resize rounded-full transition-colors hover:bg-[var(--muted)]" />;
}
