"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StochChart } from "@/components/chart/StochChart";
import { UserMenu } from "@/components/auth/UserMenu";
import {
  describeAlert,
  newAlertId,
  playAlertSound,
  requestNotificationPermission,
  showDesktopNotification,
  useAlertEngine,
  type Alert,
  type AlertEvent,
} from "@/lib/alerts";
import { DEFAULT_TOOL_STYLES, type DrawStyle, type DrawTool, type Drawing, type MagnetMode } from "@/lib/drawings";
import {
  GRIDS,
  defaultLayout,
  newLayoutId,
  setGrid,
  type ChartCell as Cell,
  type GridKind,
  type Layout,
  type SavedLayout,
} from "@/lib/layout";
import { ChartLink, ReplayFeed, useCandleFeed, type BarFeed } from "@/lib/market/feed";
import { DEFAULT_FAVORITE_INTERVALS, type Interval } from "@/lib/market/types";
import {
  DEFAULT_THEME,
  MAX_STOCHS,
  defaultStoch,
  presetStochs,
  themeVars,
  upgradeTheme,
  usePersistentState,
  type StochConfig,
  type Theme,
} from "@/lib/settings";
import { useAccountSync } from "@/lib/sync";
import { AlertDialog, AlertToasts, AlertsPanel } from "./Alerts";
import { ChartCell } from "./ChartCell";
import { ChartTypeMenu, IntervalPicker, LayoutMenu, StochMenu } from "./Menus";
import { ReplayBar } from "./ReplayBar";
import { SettingsDialog } from "./SettingsDialog";
import { StochDialog } from "./StochDialog";
import { SyncStatus } from "./SyncStatus";
import { ToolBar } from "./ToolBar";
import { DEFAULT_WATCHLIST, Watchlist, formatPrice } from "./Watchlist";

const NO_DRAWINGS: Drawing[] = [];
const defaultTheme = () => DEFAULT_THEME;
const defaultWatchlist = () => DEFAULT_WATCHLIST;
const emptyDrawings = (): Record<string, Drawing[]> => ({});
const emptyToolStyles = (): Partial<Record<DrawTool, DrawStyle>> => ({});
const emptyPicks = (): Record<string, DrawTool> => ({});
const defaultSplit = () => ({ width: 420, sync: true });
const defaultFavorites = () => DEFAULT_FAVORITE_INTERVALS;
const noAlerts = (): Alert[] => [];
const noLayouts = (): SavedLayout[] => [];
const magnetOff = (): MagnetMode => "off";
const watchlistTab = (): SidebarTab => "watchlist";
const no = () => false;

type SidebarTab = "watchlist" | "alerts" | null;
type History = { undo: Drawing[][]; redo: Drawing[][] };

/** Edits closer together than this (dragging a color picker) undo as one step. */
const COALESCE_MS = 400;
const MAX_UNDO = 100;

const GRID_CLASS: Record<GridKind, string> = {
  "1": "grid-cols-1 grid-rows-1",
  "2v": "grid-cols-2 grid-rows-1",
  "2h": "grid-cols-1 grid-rows-2",
  "3": "grid-cols-2 grid-rows-2 [&>*:first-child]:row-span-2",
  "4": "grid-cols-2 grid-rows-2",
};

/** Saved layouts from older versions or other devices may be incomplete. */
function validLayout(l: Layout): Layout {
  const grid = GRIDS.find((g) => g.value === l?.grid);
  if (!grid || !Array.isArray(l.cells) || l.cells.length !== grid.count) return defaultLayout();
  const cells = l.cells.map((c) => ({ ...c, chartType: c.chartType ?? "candles" }));
  return { ...l, cells, active: Math.min(Math.max(0, l.active ?? 0), cells.length - 1) };
}

const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
};

export function Workspace() {
  const syncStatus = useAccountSync();

  const [theme, setTheme] = usePersistentState<Theme>("tos.theme.v1", defaultTheme);
  const [stochs, setStochs] = usePersistentState<StochConfig[]>("tos.stochs.v1", presetStochs);
  const [watchlist, setWatchlist] = usePersistentState<string[]>("tos.watchlist.v1", defaultWatchlist);
  const [drawingsBySymbol, setDrawingsBySymbol] = usePersistentState("tos.drawings.v1", emptyDrawings);
  const [toolStyles, setToolStyles] = usePersistentState("tos.toolStyles.v1", emptyToolStyles);
  const [groupPicks, setGroupPicks] = usePersistentState("tos.toolGroups.v1", emptyPicks);
  const [stayInDrawingMode, setStayInDrawingMode] = usePersistentState("tos.stayDrawing.v1", no);
  const [magnet, setMagnet] = usePersistentState("tos.magnet.v1", magnetOff);
  const [split, setSplit] = usePersistentState("tos.split.v1", defaultSplit);
  const [favorites, setFavorites] = usePersistentState("tos.intervals.v1", defaultFavorites);
  const [savedLayout, setLayout] = usePersistentState<Layout>("tos.layout.v1", defaultLayout);
  const [savedLayouts, setSavedLayouts] = usePersistentState("tos.savedLayouts.v1", noLayouts);
  const [alerts, setAlerts] = usePersistentState("tos.alerts.v1", noAlerts);
  const [sidebar, setSidebar] = usePersistentState<SidebarTab>("tos.sidebar.v1", watchlistTab);

  const [tool, setTool] = useState<DrawTool | null>(null);
  const [editing, setEditing] = useState<StochConfig | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [history, setHistory] = useState<Record<string, History>>({});
  const [alertDraft, setAlertDraft] = useState<Alert | null>(null);
  const [toasts, setToasts] = useState<AlertEvent[]>([]);
  const [alertLog, setAlertLog] = useState<AlertEvent[]>([]);
  const [replay, setReplay] = useState<ReplayFeed | null>(null);
  const [replayPick, setReplayPick] = useState(false);

  const [link] = useState(() => new ChartLink());
  const [crossLink] = useState(() => new ChartLink());
  const lastEdit = useRef<{ symbol: string; at: number } | null>(null);
  const splitRef = useRef<HTMLDivElement>(null);

  const layout = useMemo(() => validLayout(savedLayout), [savedLayout]);
  const fullTheme = useMemo(() => upgradeTheme(theme), [theme]);
  const activeCell = layout.cells[layout.active];
  const symbol = activeCell.symbol;

  // One feed per chart slot (up to four); empty slots load nothing.
  const slot = (i: number) => layout.cells[i] ?? { symbol: "", interval: "1h" };
  const f0 = useCandleFeed(slot(0).symbol, slot(0).interval);
  const f1 = useCandleFeed(slot(1).symbol, slot(1).interval);
  const f2 = useCandleFeed(slot(2).symbol, slot(2).interval);
  const f3 = useCandleFeed(slot(3).symbol, slot(3).interval);
  const feeds = [f0, f1, f2, f3];
  const liveFeed = feeds[layout.active].feed;
  const shownFeed = (i: number): BarFeed =>
    i === layout.active && replay && !replayPick ? replay : feeds[i].feed;
  const activeFeed = shownFeed(layout.active);

  const drawings = drawingsBySymbol[symbol] ?? NO_DRAWINGS;
  const toolStyle = useMemo(
    () => (tool ? { ...DEFAULT_TOOL_STYLES[tool], ...toolStyles[tool] } : null),
    [tool, toolStyles],
  );

  // --- Layout ----------------------------------------------------------------
  const exitReplay = useCallback(() => {
    replay?.destroy();
    setReplay(null);
    setReplayPick(false);
  }, [replay]);

  const updateActive = (patch: Partial<Cell>) => {
    if (patch.symbol !== undefined || patch.interval !== undefined) exitReplay();
    setLayout((l) => {
      const v = validLayout(l);
      return { ...v, cells: v.cells.map((c, i) => (i === v.active ? { ...c, ...patch } : c)) };
    });
  };
  const selectSymbol = (s: string) => updateActive({ symbol: s });
  const activate = (i: number) => {
    if (i === layout.active) return;
    exitReplay();
    setLayout((l) => ({ ...validLayout(l), active: i }));
  };

  const saveLayoutAs = (name: string) =>
    setSavedLayouts((all) => {
      const existing = all.find((l) => l.name === name);
      const entry: SavedLayout = { id: existing?.id ?? newLayoutId(), name, savedAt: Date.now(), layout, stochs };
      return existing ? all.map((l) => (l.id === existing.id ? entry : l)) : [...all, entry];
    });
  const loadLayout = (l: SavedLayout) => {
    exitReplay();
    setLayout(validLayout(l.layout));
    if (Array.isArray(l.stochs)) setStochs(l.stochs);
  };

  // --- Stochastics -----------------------------------------------------------
  const updateStoch = useCallback(
    (cfg: StochConfig) => setStochs((all) => all.map((s) => (s.id === cfg.id ? cfg : s))),
    [setStochs],
  );
  const removeStoch = useCallback((id: string) => setStochs((all) => all.filter((s) => s.id !== id)), [setStochs]);
  const toggleStoch = useCallback(
    (id: string) => setStochs((all) => all.map((s) => (s.id === id ? { ...s, hidden: !s.hidden } : s))),
    [setStochs],
  );
  const editStoch = useCallback((id: string) => setEditing(stochs.find((s) => s.id === id) ?? null), [stochs]);

  // --- Drawings, undo / redo -------------------------------------------------
  const saveDrawings = (sym: string, next: Drawing[]) => {
    const prev = drawingsBySymbol[sym] ?? NO_DRAWINGS;
    const now = Date.now();
    const coalesce = lastEdit.current?.symbol === sym && now - lastEdit.current.at < COALESCE_MS;
    lastEdit.current = { symbol: sym, at: now };
    setHistory((h) => {
      const cur = h[sym] ?? { undo: [], redo: [] };
      const undo = coalesce && cur.undo.length ? cur.undo : [...cur.undo, prev].slice(-MAX_UNDO);
      return { ...h, [sym]: { undo, redo: [] } };
    });
    setDrawingsBySymbol((m) => ({ ...m, [sym]: next }));
  };

  const undoRedo = (dir: "undo" | "redo") => {
    const h = history[symbol];
    const from = dir === "undo" ? h?.undo : h?.redo;
    if (!from?.length) return;
    const target = from[from.length - 1];
    lastEdit.current = null;
    setHistory((all) => {
      const cur = all[symbol] ?? { undo: [], redo: [] };
      return dir === "undo"
        ? { ...all, [symbol]: { undo: cur.undo.slice(0, -1), redo: [...cur.redo, drawings] } }
        : { ...all, [symbol]: { undo: [...cur.undo, drawings], redo: cur.redo.slice(0, -1) } };
    });
    setDrawingsBySymbol((m) => ({ ...m, [symbol]: target }));
  };

  const toolDone = useCallback(() => setTool(null), []);
  const rememberToolStyle = useCallback(
    (t: DrawTool, style: DrawStyle) => setToolStyles((m) => ({ ...m, [t]: style })),
    [setToolStyles],
  );

  // --- Alerts ----------------------------------------------------------------
  const newAlert = (target: Alert["target"]): Alert => ({
    id: newAlertId(),
    symbol,
    condition: "crossing",
    target,
    message: "",
    frequency: "once",
    active: true,
    createdAt: 0,
  });
  const createPriceAlert = () => {
    requestNotificationPermission();
    const price = liveFeed.data.at(-1)?.close ?? 0;
    setAlertDraft(newAlert({ kind: "price", price: Number(price.toPrecision(8)) }));
  };
  const createDrawingAlert = (drawingId: string) => {
    requestNotificationPermission();
    setAlertDraft(newAlert({ kind: "drawing", drawingId }));
  };
  const saveAlert = (a: Alert) =>
    setAlerts((all) => (all.some((x) => x.id === a.id) ? all.map((x) => (x.id === a.id ? a : x)) : [...all, a]));

  useAlertEngine(alerts, drawingsBySymbol, (a, price) => {
    const now = Date.now();
    const text = a.message || describeAlert(a, drawingsBySymbol[a.symbol], formatPrice);
    const ev: AlertEvent = { id: `${a.id}-${now}`, alertId: a.id, symbol: a.symbol, text, price, at: now };
    setAlerts((all) =>
      all.map((x) => (x.id === a.id ? { ...x, triggeredAt: now, active: x.frequency === "every" } : x)),
    );
    setToasts((t) => [...t, ev]);
    setAlertLog((l) => [ev, ...l].slice(0, 100));
    playAlertSound();
    showDesktopNotification(`TradingOS alert: ${a.symbol}`, text);
  });

  const alertPricesFor = (sym: string) =>
    alerts.flatMap((a) => (a.active && a.symbol === sym && a.target.kind === "price" ? [a.target.price] : []));

  // --- Bar replay ------------------------------------------------------------
  const startReplayPick = () => {
    setTool(null);
    setReplayPick(true);
  };
  const pickReplayStart = (time: number) => {
    const r = replay ?? new ReplayFeed(liveFeed);
    r.pause();
    r.start(time);
    setReplay(r);
    setReplayPick(false);
  };
  const cancelPick = () => (replay ? setReplayPick(false) : exitReplay());

  // --- Keyboard shortcuts ----------------------------------------------------
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keys.current = (e) => {
      if (isTyping(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === "z" && !e.shiftKey) {
        e.preventDefault();
        undoRedo("undo");
      } else if (mod && (k === "y" || (k === "z" && e.shiftKey))) {
        e.preventDefault();
        undoRedo("redo");
      } else if (e.altKey && k === "a") {
        e.preventDefault();
        createPriceAlert();
      } else if (e.shiftKey && e.key === "ArrowRight" && replay && !replayPick) {
        e.preventDefault();
        replay.step();
      } else if (e.key === "Escape" && replayPick) {
        cancelPick();
      }
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Stop a replay's timer if the page goes away.
  useEffect(() => () => replay?.destroy(), [replay]);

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

  const stochWidth = dragWidth ?? split.width;
  const multi = layout.cells.length > 1;
  const h = history[symbol];

  return (
    <div className="flex h-screen flex-col bg-[var(--bg)] text-[var(--text)]" style={themeVars(fullTheme)}>
      {/* Top bar */}
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-[var(--border)] bg-[var(--panel)] px-3">
        <span className="mr-1 font-bold tracking-tight">
          Trading<span className="text-[var(--accent)]">OS</span>
        </span>

        <SymbolInput key={`${layout.active}:${symbol}`} symbol={symbol} onSubmit={selectSymbol} />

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
            onLoadPreset={() => setStochs(presetStochs())}
            onEdit={editStoch}
            onRemove={removeStoch}
          />
        </div>

        <div className="flex items-center gap-1 border-l border-[var(--border)] pl-2">
          <HeaderButton title="Create alert (Alt+A)" onClick={createPriceAlert}>
            ⏰ Alert
          </HeaderButton>
          <HeaderButton
            title="Bar replay: play the chart forward from a past bar"
            active={!!replay || replayPick}
            onClick={() => (replay || replayPick ? exitReplay() : startReplayPick())}
          >
            ⏪ Replay
          </HeaderButton>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <LayoutMenu
            grid={layout.grid}
            crosshairSync={layout.crosshairSync}
            saved={savedLayouts}
            onGrid={(g) => {
              exitReplay();
              setLayout((l) => setGrid(validLayout(l), g));
            }}
            onCrosshairSync={(crosshairSync) => setLayout((l) => ({ ...validLayout(l), crosshairSync }))}
            onSave={saveLayoutAs}
            onLoad={loadLayout}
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
          onTool={(t) => {
            if (t && replayPick) cancelPick();
            setTool(t);
          }}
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
            drawings.length &&
            confirm(`Remove all ${drawings.length} drawing(s) on ${symbol}?`) &&
            saveDrawings(symbol, [])
          }
          symbol={symbol}
        />

        {/* Charts on the left, Stochastics split on the right */}
        <div ref={splitRef} className="flex min-w-0 flex-1">
          <main className={`grid min-w-0 flex-1 ${GRID_CLASS[layout.grid]}`}>
            {layout.cells.map((cell, i) => {
              const active = i === layout.active;
              return (
                <ChartCell
                  key={cell.id}
                  cell={cell}
                  feed={shownFeed(i)}
                  notice={feeds[i].notice}
                  active={active}
                  multi={multi}
                  onActivate={() => activate(i)}
                  theme={fullTheme}
                  link={link}
                  crossLink={crossLink}
                  crossSync={layout.crosshairSync}
                  sync={split.sync}
                  drawings={drawingsBySymbol[cell.symbol] ?? NO_DRAWINGS}
                  onDrawingsChange={(ds) => saveDrawings(cell.symbol, ds)}
                  tool={tool}
                  toolStyle={toolStyle}
                  stayInDrawingMode={stayInDrawingMode}
                  magnet={magnet}
                  onToolDone={toolDone}
                  onToolStyleChange={rememberToolStyle}
                  alertPrices={alertPricesFor(cell.symbol)}
                  onAlertForDrawing={createDrawingAlert}
                  onPickTime={active && replayPick ? pickReplayStart : null}
                  overlay={
                    active && (replay || replayPick) ? (
                      <ReplayBar
                        replay={replay}
                        picking={replayPick}
                        onJump={() => setReplayPick(true)}
                        onExit={exitReplay}
                        timeZone={fullTheme.timeZone}
                      />
                    ) : null
                  }
                />
              );
            })}
          </main>

          {stochs.length > 0 && (
            <>
              <div
                onMouseDown={startResize}
                title="Drag to resize"
                className="w-1 shrink-0 cursor-col-resize bg-[var(--border)] hover:bg-[var(--accent)]"
              />
              <section className="flex shrink-0 flex-col" style={{ width: stochWidth }}>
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
                    feed={activeFeed}
                    link={link}
                    sync={split.sync}
                    theme={fullTheme}
                    stochs={stochs}
                    onEditStoch={editStoch}
                    onRemoveStoch={removeStoch}
                    onToggleStoch={toggleStoch}
                  />
                </div>
              </section>
            </>
          )}
        </div>

        {/* Right sidebar: watchlist / alerts, with an icon rail like TradingView's */}
        {sidebar && (
          <aside className="flex w-64 shrink-0 flex-col border-l border-[var(--border)] bg-[var(--panel)]">
            {sidebar === "watchlist" ? (
              <Watchlist symbols={watchlist} active={symbol} onSelect={selectSymbol} onChange={setWatchlist} />
            ) : (
              <AlertsPanel
                alerts={alerts}
                log={alertLog}
                drawingsBySymbol={drawingsBySymbol}
                onCreate={createPriceAlert}
                onEdit={setAlertDraft}
                onToggle={(id) => setAlerts((all) => all.map((a) => (a.id === id ? { ...a, active: !a.active } : a)))}
                onDelete={(id) => setAlerts((all) => all.filter((a) => a.id !== id))}
                onSelectSymbol={selectSymbol}
                onClearLog={() => setAlertLog([])}
                timeZone={fullTheme.timeZone}
              />
            )}
          </aside>
        )}
        <nav className="flex w-11 shrink-0 flex-col items-center gap-1 border-l border-[var(--border)] bg-[var(--panel)] py-2">
          <RailButton label="Watchlist" active={sidebar === "watchlist"} onClick={() => setSidebar(sidebar === "watchlist" ? null : "watchlist")}>
            ☰
          </RailButton>
          <RailButton label="Alerts" active={sidebar === "alerts"} onClick={() => setSidebar(sidebar === "alerts" ? null : "alerts")}>
            <span className="relative">
              ⏰
              {alerts.some((a) => a.active) && (
                <span className="absolute -right-1.5 -top-1 rounded-full bg-[var(--accent)] px-1 text-[9px] leading-tight text-white">
                  {alerts.filter((a) => a.active).length}
                </span>
              )}
            </span>
          </RailButton>
        </nav>
      </div>

      {editing && <StochDialog initial={editing} onChange={updateStoch} onClose={() => setEditing(null)} />}
      {settingsOpen && (
        <SettingsDialog initial={fullTheme} onChange={setTheme} onClose={() => setSettingsOpen(false)} />
      )}
      {alertDraft && (
        <AlertDialog
          initial={alertDraft}
          drawings={drawingsBySymbol[alertDraft.symbol] ?? NO_DRAWINGS}
          onSave={saveAlert}
          onClose={() => setAlertDraft(null)}
        />
      )}
      <AlertToasts
        events={toasts}
        onDismiss={(id) => setToasts((t) => t.filter((e) => e.id !== id))}
        timeZone={fullTheme.timeZone}
      />
    </div>
  );
}

function SymbolInput({ symbol, onSubmit }: { symbol: string; onSubmit: (s: string) => void }) {
  const [draft, setDraft] = useState(symbol);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const s = draft.trim().toUpperCase();
        if (s) onSubmit(s);
      }}
    >
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="Symbol, e.g. NQ1!"
        className="w-36 rounded bg-[var(--hover)] px-2 py-1 text-sm uppercase outline-none ring-[var(--accent)] focus:ring-1"
      />
    </form>
  );
}

function HeaderButton({
  title,
  active,
  onClick,
  children,
}: {
  title: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      title={title}
      onClick={onClick}
      className={`flex h-8 items-center gap-1 rounded px-2 text-sm hover:bg-[var(--hover)] ${
        active ? "bg-[var(--hover)] text-[var(--accent)]" : ""
      }`}
    >
      {children}
    </button>
  );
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
      className={`flex h-9 w-9 items-center justify-center rounded text-lg hover:bg-[var(--hover)] ${
        active ? "bg-[var(--hover)] text-[var(--accent)]" : "text-[var(--muted)]"
      }`}
    >
      {children}
    </button>
  );
}
