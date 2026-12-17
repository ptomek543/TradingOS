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
import { allowedMinis } from "@/lib/backtest/accounts";
import { openMinis, openPnl, type Ledger, type Side } from "@/lib/backtest/engine";
import { Runner } from "@/lib/backtest/runner";
import type { Session } from "@/lib/backtest/session";
import { defaultTicket, previewTicket, ticketFromPosition, type Ticket } from "@/lib/backtest/ticket";
import { DEFAULT_TOOL_STYLES, type DrawStyle, type DrawTool, type Drawing, type MagnetMode } from "@/lib/drawings";
import { formatPrice, money, qtyText } from "@/lib/format";
import { GRIDS, newLayoutId, setGrid, type ChartCell as Cell, type GridKind, type Layout, type SavedLayout } from "@/lib/layout";
import { ChartLink } from "@/lib/market/feed";
import { instrument, roundToTick } from "@/lib/market/instruments";
import { DEFAULT_FAVORITE_INTERVALS, intervalSeconds, type Interval } from "@/lib/market/types";
import { MAX_STOCHS, defaultStoch, presetStochs, usePersistentState, type StochConfig, type Theme } from "@/lib/settings";
import { AccountPanel } from "./AccountPanel";
import { OrderPanel } from "./OrderPanel";
import { ReplayControls, nextNyTime, nextSessionOpen } from "./ReplayControls";
import { TradesPanel } from "./TradesPanel";

const NO_DRAWINGS: Drawing[] = [];
const emptyToolStyles = (): Partial<Record<DrawTool, DrawStyle>> => ({});
const emptyPicks = (): Record<string, DrawTool> => ({});
const defaultSplit = () => ({ width: 420, sync: true });
const defaultFavorites = () => DEFAULT_FAVORITE_INTERVALS;
const noLayouts = (): SavedLayout[] => [];
const magnetOff = (): MagnetMode => "off";
const no = () => false;
const defaultPanels = () => ({ side: "order" as SideTab | null, bottom: 230, bottomOpen: true });

type SideTab = "order" | "account";
type UndoHistory = { undo: Drawing[][]; redo: Drawing[][] };

const COALESCE_MS = 400;
const MAX_UNDO = 100;

const GRID_CLASS: Record<GridKind, string> = {
  "1": "grid-cols-1 grid-rows-1",
  "2v": "grid-cols-2 grid-rows-1",
  "2h": "grid-cols-1 grid-rows-2",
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

/** A running backtest: synced charts on one replay clock, the order ticket, the account and the journal. */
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
  const [ticket, setTicket] = usePersistentState<Ticket>("tos.ticket.v1", defaultTicket);
  const [panels, setPanels] = usePersistentState("tos.panels.v1", defaultPanels);

  const [tool, setTool] = useState<DrawTool | null>(null);
  const [editing, setEditing] = useState<StochConfig | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [undo, setUndo] = useState<Record<string, UndoHistory>>({});
  const [toast, setToast] = useState<{ text: string; kind: "ok" | "err"; id: number } | null>(null);
  const [menu, setMenu] = useState<{ symbol: string; price: number; x: number; y: number } | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);

  const [link] = useState(() => new ChartLink());
  const [crossLink] = useState(() => new ChartLink());
  const lastEdit = useRef<{ symbol: string; at: number } | null>(null);
  const splitRef = useRef<HTMLDivElement>(null);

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
  const preview = previewTicket(ticket, symbol, price(symbol), ledger.balance);
  const send = (t: Ticket, sym: string) => {
    const p = previewTicket(t, sym, price(sym), ledger.balance);
    if (!p.request) return flash(p.problem ?? "Can't place this order.");
    const err = runner.placeOrder(p.request);
    if (err) return flash(err);
    const r = p.request;
    flash(
      `${r.side === "buy" ? "Bought" : "Sold"} ${qtyText(r.qty)} ${sym}${r.type === "market" ? "" : ` ${r.type} @ ${formatPrice(r.price!, sym)}`}`,
      "ok",
    );
  };
  const quickTrade = (sym: string, side: Side) => send({ ...ticket, side, type: "market" }, sym);
  const placeAt = (sym: string, side: Side, type: "limit" | "stop", at: number) =>
    send({ ...ticket, side, type, price: String(at) }, sym);

  const fromPosition = (d: Drawing) => {
    const [entry, target, stop] = d.points;
    const side: Side = d.tool === "long" ? "buy" : "sell";
    const market = price(symbol);
    if (market === undefined) return flash("No price yet: step the replay forward first.");
    const inst = instrument(symbol);
    const round = (p: number) => roundToTick(inst, p);
    setTicket(ticketFromPosition(ticket, side, round(entry.price), round(target.price), round(stop.price), market));
    setPanels((p) => ({ ...p, side: "order" }));
  };

  // Trade and order lines on each symbol's chart.
  const linesFor = (sym: string): TradeLine[] => {
    const inst = instrument(sym);
    const fmt = (p: number) => formatPrice(p, sym);
    const out: TradeLine[] = [];
    const last = price(sym);
    for (const t of ledger.open) {
      if (t.symbol !== sym) continue;
      const pnl = last === undefined ? 0 : openPnl(t, last) - t.commission;
      const dir = t.side === "buy" ? "Long" : "Short";
      out.push({
        key: `${t.id}`,
        ref: t.id,
        kind: "entry",
        price: t.entry,
        color: pnl >= 0 ? "#089981" : "#f23645",
        label: `${dir} ${qtyText(t.qty)} · ${money(pnl, true)}`,
        closable: true,
        addStop: t.sl === undefined,
        addTarget: t.tp === undefined,
      });
      const at = (p: number) => (p - t.entry) * (t.side === "buy" ? 1 : -1) * t.qty * inst.pointValue;
      if (t.sl !== undefined)
        out.push({ key: `${t.id}:sl`, ref: t.id, kind: "sl", price: t.sl, color: "#f23645", label: `SL ${fmt(t.sl)} · ${money(at(t.sl), true)}`, draggable: true, closable: true, dashed: true });
      if (t.tp !== undefined)
        out.push({ key: `${t.id}:tp`, ref: t.id, kind: "tp", price: t.tp, color: "#089981", label: `TP ${fmt(t.tp)} · ${money(at(t.tp), true)}`, draggable: true, closable: true, dashed: true });
    }
    for (const o of ledger.orders) {
      if (o.symbol !== sym) continue;
      out.push({
        key: o.id,
        ref: o.id,
        kind: "order",
        price: o.price,
        color: o.side === "buy" ? "#2962ff" : "#f7525f",
        label: `${o.side === "buy" ? "Buy" : "Sell"} ${o.type} ${qtyText(o.qty)} @ ${fmt(o.price)}`,
        draggable: true,
        closable: true,
        dashed: true,
      });
      if (o.sl !== undefined)
        out.push({ key: `${o.id}:sl`, ref: o.id, kind: "sl", price: o.sl, color: "#f2364599", label: `SL ${fmt(o.sl)}`, draggable: true, dashed: true });
      if (o.tp !== undefined)
        out.push({ key: `${o.id}:tp`, ref: o.id, kind: "tp", price: o.tp, color: "#08998199", label: `TP ${fmt(o.tp)}`, draggable: true, dashed: true });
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
      else if (e.altKey && e.code === "KeyQ") go(() => quickTrade(symbol, e.shiftKey ? "sell" : "buy"));
      else if (e.shiftKey && e.code === "KeyY") go(() => void runner.jumpTo(nextSessionOpen(runner.now)));
      else if (e.shiftKey && e.code === "KeyN") go(() => void runner.jumpTo(nextNyTime(runner.now, 9, 30)));
      else if (e.key === "Tab") go(() => setPanels((p) => ({ ...p, side: p.side === "account" ? "order" : "account" })));
      else if (e.key === "Escape") setMenu(null);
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
  const profit = ledger.balance - rules.startBalance;
  const minis = allowedMinis(rules, profit);
  const sizeNote =
    instrument(symbol).qtyStep >= 1 && isFinite(minis) ? `${fmtMinis(openMinis(ledger))}/${minis} minis open` : null;
  const statusKey = ledger.status === "active" ? null : `${ledger.status}:${ledger.statusText}`;

  return (
    <div className="flex h-screen flex-col bg-[var(--bg)] text-[var(--text)]">
      {/* Top bar */}
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-[var(--border)] bg-[var(--panel)] px-2">
        <button
          onClick={onExit}
          title="Back to your sessions"
          className="flex h-8 items-center gap-1 rounded px-2 text-sm text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]"
        >
          ← <span className="max-w-40 truncate font-medium text-[var(--text)]">{session.name}</span>
        </button>

        <div className="border-l border-[var(--border)] pl-2">
          <IntervalPicker
            value={activeCell.interval}
            favorites={favorites}
            onChange={(interval: Interval) => updateActive({ interval })}
            onFavoritesChange={setFavorites}
          />
        </div>
        <div className="flex items-center gap-1 border-l border-[var(--border)] pl-2">
          <ChartTypeMenu value={activeCell.chartType} onChange={(chartType) => updateActive({ chartType })} />
          <StochMenu
            stochs={stochs}
            onAdd={() => setStochs((all) => (all.length < MAX_STOCHS ? [...all, defaultStoch()] : all))}
            onLoadPreset={() => setStochs(() => presetStochs())}
            onEdit={editStoch}
            onRemove={removeStoch}
          />
        </div>

        <div className="border-l border-[var(--border)] pl-2">
          <ReplayControls
            now={session.now}
            state={runner.state}
            speed={session.speed}
            step={session.step}
            autoStep={autoStep}
            timeZone={theme.timeZone}
            onPlay={() => runner.play()}
            onPause={() => runner.pause()}
            onStep={step}
            onSpeed={(s) => runner.setSpeed(s)}
            onStepSize={(s) => runner.setStep(s)}
            onJump={(t) => void runner.jumpTo(t)}
          />
        </div>

        <div className="ml-auto flex items-center gap-2">
          <AccountPill ledger={ledger} startBalance={rules.startBalance} onClick={() => setPanels((p) => ({ ...p, side: "account" }))} />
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
            className="flex h-8 w-8 items-center justify-center rounded text-lg text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]"
          >
            ⚙
          </button>
          <SyncStatus status={syncStatus} />
          <UserMenu />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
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

        <div className="flex min-w-0 flex-1 flex-col">
          <div ref={splitRef} className="flex min-h-0 flex-1">
            <main className={`grid min-w-0 flex-1 ${GRID_CLASS[layout.grid]}`}>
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
                  onContextMenu={(p, x, y) => setMenu({ symbol: cell.symbol, price: roundToTick(instrument(cell.symbol), p), x, y })}
                  onPositionOrder={fromPosition}
                  onQuickTrade={(side) => quickTrade(cell.symbol, side)}
                  quickSize={sizeText(previewTicket({ ...ticket, type: "market" }, cell.symbol, price(cell.symbol), ledger.balance).qty)}
                  lastPrice={price(cell.symbol)}
                />
              ))}
            </main>

            {stochs.length > 0 && (
              <>
                <div
                  onMouseDown={startResize}
                  title="Drag to resize"
                  className="w-1 shrink-0 cursor-col-resize bg-[var(--border)] hover:bg-[var(--accent)]"
                />
                <section className="flex shrink-0 flex-col" style={{ width: dragWidth ?? split.width }}>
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
                timeZone={theme.timeZone}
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
              className="flex h-7 shrink-0 items-center gap-3 border-t border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--muted)] hover:text-[var(--text)]"
            >
              ▴ Positions ({ledger.open.length}) · Orders ({ledger.orders.length}) · History ({ledger.closed.length})
            </button>
          )}
        </div>

        {/* Right: order ticket / account rules */}
        {panels.side && (
          <aside className="flex w-[300px] shrink-0 flex-col border-l border-[var(--border)] bg-[var(--panel)]">
            <div className="flex h-9 shrink-0 border-b border-[var(--border)] text-sm">
              {(
                [
                  ["order", "Order"],
                  ["account", "Account"],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  onClick={() => setPanels((p) => ({ ...p, side: v }))}
                  className={`flex-1 ${panels.side === v ? "border-b-2 border-[var(--accent)] font-medium" : "text-[var(--muted)] hover:text-[var(--text)]"}`}
                >
                  {label}
                  {v === "account" && ledger.status !== "active" && (
                    <span className={`ml-1.5 inline-block h-2 w-2 rounded-full ${ledger.status === "passed" ? "bg-[#089981]" : "bg-[#f23645]"}`} />
                  )}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {panels.side === "order" ? (
                <OrderPanel
                  symbol={symbol}
                  ticket={ticket}
                  onChange={setTicket}
                  preview={preview}
                  onSubmit={() => send(ticket, symbol)}
                  sizeNote={sizeNote}
                />
              ) : (
                <AccountPanel
                  rules={rules}
                  ledger={ledger}
                  onPayout={(amount) => runner.takePayout(amount)}
                  onRestart={() => restart(runner)}
                />
              )}
            </div>
          </aside>
        )}
        <nav className="flex w-11 shrink-0 flex-col items-center gap-1 border-l border-[var(--border)] bg-[var(--panel)] py-2">
          <RailButton label="Order ticket" active={panels.side === "order"} onClick={() => setPanels((p) => ({ ...p, side: p.side === "order" ? null : "order" }))}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M3 13l4-4 3 3 5-6" />
              <path d="M11 6h4v4" />
            </svg>
          </RailButton>
          <RailButton label="Account & rules (Tab)" active={panels.side === "account"} onClick={() => setPanels((p) => ({ ...p, side: p.side === "account" ? null : "account" }))}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M9 2l6 2.5v4c0 3.5-2.5 6-6 7.5-3.5-1.5-6-4-6-7.5v-4z" />
              <path d="M6.5 9l2 2 3-3.5" />
            </svg>
          </RailButton>
        </nav>
      </div>

      {menu && (
        <OrderMenu
          {...menu}
          market={price(menu.symbol)}
          onClose={() => setMenu(null)}
          onPlace={(side, type) => {
            setMenu(null);
            const inst = instrument(menu.symbol);
            placeAt(menu.symbol, side, type, roundToTick(inst, menu.price));
          }}
          onTicket={() => {
            const inst = instrument(menu.symbol);
            const market = price(menu.symbol) ?? menu.price;
            const px = roundToTick(inst, menu.price);
            const side = ticket.side;
            const type = (side === "buy") === px < market ? "limit" : "stop";
            setTicket({ ...ticket, type, price: String(px) });
            setPanels((p) => ({ ...p, side: "order" }));
            setMenu(null);
          }}
        />
      )}

      {toast && (
        <div
          key={toast.id}
          className={`fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-md px-4 py-2 text-sm shadow-2xl ${
            toast.kind === "ok" ? "bg-[#089981] text-white" : "bg-[#f23645] text-white"
          }`}
        >
          {toast.text}
        </div>
      )}

      {statusKey && dismissed !== statusKey && (
        <StatusDialog
          ledger={ledger}
          onClose={() => setDismissed(statusKey)}
          onRestart={() => {
            setDismissed(statusKey);
            restart(runner);
          }}
          onStats={() => {
            setDismissed(statusKey);
            setPanels((p) => ({ ...p, bottomOpen: true, side: "account" }));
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

const fmtMinis = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const sizeText = (q: number) => (q ? qtyText(q) : "—");

function AccountPill({ ledger, startBalance, onClick }: { ledger: Ledger; startBalance: number; onClick: () => void }) {
  const open = ledger.open.reduce((s, t) => s + openPnl(t, ledger.lastPrice[t.symbol] ?? t.entry), 0);
  const profit = ledger.balance - startBalance;
  const status =
    ledger.status === "failed" ? (
      <span className="rounded bg-[#f23645] px-1.5 text-[10px] font-bold text-white">FAILED</span>
    ) : ledger.status === "passed" ? (
      <span className="rounded bg-[#089981] px-1.5 text-[10px] font-bold text-white">PASSED</span>
    ) : null;
  return (
    <button onClick={onClick} title="Account & rules" className="flex items-center gap-3 rounded px-2 py-1 text-xs hover:bg-[var(--hover)]">
      {status}
      <span className="flex flex-col items-end leading-tight">
        <span className="text-[var(--muted)]">Balance</span>
        <span className="font-semibold tabular-nums">{money(ledger.balance)}</span>
      </span>
      <span className="flex flex-col items-end leading-tight">
        <span className="text-[var(--muted)]">P&amp;L</span>
        <span className="font-semibold tabular-nums" style={{ color: profit >= 0 ? "#3ddc97" : "#ff8a8a" }}>
          {money(profit, true)}
        </span>
      </span>
      {ledger.open.length > 0 && (
        <span className="flex flex-col items-end leading-tight">
          <span className="text-[var(--muted)]">Open</span>
          <span className="font-semibold tabular-nums" style={{ color: open >= 0 ? "#3ddc97" : "#ff8a8a" }}>
            {money(open, true)}
          </span>
        </span>
      )}
    </button>
  );
}

function OrderMenu({
  symbol,
  price,
  x,
  y,
  market,
  onClose,
  onPlace,
  onTicket,
}: {
  symbol: string;
  price: number;
  x: number;
  y: number;
  market: number | undefined;
  onClose: () => void;
  onPlace: (side: Side, type: "limit" | "stop") => void;
  onTicket: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [onClose]);
  const px = formatPrice(price, symbol);
  const below = market === undefined || price < market;
  const items: [string, Side, "limit" | "stop"][] = below
    ? [
        [`Buy limit @ ${px}`, "buy", "limit"],
        [`Sell stop @ ${px}`, "sell", "stop"],
      ]
    : [
        [`Sell limit @ ${px}`, "sell", "limit"],
        [`Buy stop @ ${px}`, "buy", "stop"],
      ];
  return (
    <div
      ref={ref}
      className="fixed z-50 w-60 rounded-md border border-[var(--border)] bg-[var(--panel)] py-1 text-sm shadow-2xl"
      style={{ left: Math.min(x, window.innerWidth - 250), top: Math.min(y, window.innerHeight - 140) }}
    >
      <div className="px-3 pb-1 pt-1 text-[11px] text-[var(--muted)]">{symbol} · size, stop and target from the ticket</div>
      {items.map(([label, side, type]) => (
        <button key={label} onClick={() => onPlace(side, type)} className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--hover)]">
          <span className={`h-2 w-2 rounded-full ${side === "buy" ? "bg-[#2962ff]" : "bg-[#f23645]"}`} />
          {label}
        </button>
      ))}
      <div className="my-1 border-t border-[var(--border)]" />
      <button onClick={onTicket} className="w-full px-3 py-1.5 text-left hover:bg-[var(--hover)]">
        Open order ticket at {px}…
      </button>
    </div>
  );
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-[420px] rounded-xl border border-[var(--border)] bg-[var(--panel)] p-6 text-center shadow-2xl"
      >
        <div className="text-5xl">{passed ? "🏆" : "⛔"}</div>
        <h2 className="mt-3 text-xl font-bold">{passed ? "Evaluation passed" : "Account failed"}</h2>
        <p className="mt-2 text-sm text-[var(--muted)]">{ledger.statusText}</p>
        <div className="mt-5 flex justify-center gap-2">
          <button onClick={onStats} className="rounded-md border border-[var(--border)] px-3 py-2 text-sm hover:bg-[var(--hover)]">
            View stats
          </button>
          <button onClick={onRestart} className="rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white hover:brightness-110">
            Retry from the start
          </button>
          {passed && (
            <button onClick={onClose} className="rounded-md border border-[var(--border)] px-3 py-2 text-sm hover:bg-[var(--hover)]">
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
  return <div onMouseDown={start} className="h-1 shrink-0 cursor-row-resize bg-[var(--border)] hover:bg-[var(--accent)]" />;
}

function RailButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      title={label}
      onClick={onClick}
      className={`flex h-9 w-9 items-center justify-center rounded hover:bg-[var(--hover)] ${
        active ? "bg-[var(--hover)] text-[var(--accent)]" : "text-[var(--muted)]"
      }`}
    >
      {children}
    </button>
  );
}
