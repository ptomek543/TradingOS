"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PriceChart } from "@/components/chart/PriceChart";
import { StochChart } from "@/components/chart/StochChart";
import { UserMenu } from "@/components/auth/UserMenu";
import { DEFAULT_TOOL_STYLES, TOOLS, type DrawStyle, type DrawTool, type Drawing } from "@/lib/drawings";
import { providerFor } from "@/lib/market";
import { ChartLink, useCandleFeed } from "@/lib/market/feed";
import { INTERVALS, type Candle, type Interval } from "@/lib/market/types";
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
import { SettingsDialog } from "./SettingsDialog";
import { StochDialog } from "./StochDialog";
import { DEFAULT_WATCHLIST, Watchlist, formatPrice } from "./Watchlist";

const NO_DRAWINGS: Drawing[] = [];
const defaultTheme = () => DEFAULT_THEME;
const defaultWatchlist = () => DEFAULT_WATCHLIST;
const emptyDrawings = (): Record<string, Drawing[]> => ({});
const emptyToolStyles = (): Partial<Record<DrawTool, DrawStyle>> => ({});
const defaultSplit = () => ({ width: 420, sync: true });
const no = () => false;

export function Workspace() {
  const [symbol, setSymbol] = useState("BTCUSDT");
  const [interval, setTimeframe] = useState<Interval>("1h");
  const [draft, setDraft] = useState("BTCUSDT");
  const [last, setLast] = useState<Candle | null>(null);
  const [tool, setTool] = useState<DrawTool | null>(null);

  const [theme, setTheme] = usePersistentState<Theme>("tos.theme.v1", defaultTheme);
  const [stochs, setStochs] = usePersistentState<StochConfig[]>("tos.stochs.v1", presetStochs);
  const [watchlist, setWatchlist] = usePersistentState<string[]>("tos.watchlist.v1", defaultWatchlist);
  const [drawingsBySymbol, setDrawingsBySymbol] = usePersistentState("tos.drawings.v1", emptyDrawings);
  const [toolStyles, setToolStyles] = usePersistentState("tos.toolStyles.v1", emptyToolStyles);
  const [stayInDrawingMode, setStayInDrawingMode] = usePersistentState("tos.stayDrawing.v1", no);
  const [split, setSplit] = usePersistentState("tos.split.v1", defaultSplit);

  const [editing, setEditing] = useState<StochConfig | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [indicatorsOpen, setIndicatorsOpen] = useState(false);
  const [dragWidth, setDragWidth] = useState<number | null>(null);

  const { feed, notice } = useCandleFeed(symbol, interval);
  const [link] = useState(() => new ChartLink());

  // Older saved themes may miss newer keys.
  const fullTheme = useMemo(() => upgradeTheme(theme), [theme]);
  const indicatorsRef = useRef<HTMLDivElement>(null);
  const splitRef = useRef<HTMLDivElement>(null);
  const closeIndicators = useCallback(() => setIndicatorsOpen(false), []);

  const drawings = drawingsBySymbol[symbol] ?? NO_DRAWINGS;
  const toolStyle = useMemo(
    () => (tool ? { ...DEFAULT_TOOL_STYLES[tool], ...toolStyles[tool] } : null),
    [tool, toolStyles],
  );

  const selectSymbol = useCallback((s: string) => {
    setSymbol(s);
    setDraft(s);
    setLast(null);
  }, []);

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

  const saveDrawings = useCallback(
    (ds: Drawing[]) => setDrawingsBySymbol((m) => ({ ...m, [symbol]: ds })),
    [setDrawingsBySymbol, symbol],
  );
  const toolDone = useCallback(() => setTool(null), []);
  const rememberToolStyle = useCallback(
    (t: DrawTool, style: DrawStyle) => setToolStyles((m) => ({ ...m, [t]: style })),
    [setToolStyles],
  );

  // Divider between the price chart and the Stochastics split.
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

  const change = last ? last.close - last.open : 0;
  const stochWidth = dragWidth ?? split.width;

  return (
    <div className="flex h-screen flex-col bg-[var(--bg)] text-[var(--text)]" style={themeVars(fullTheme)}>
      {/* Top bar */}
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-[var(--border)] bg-[var(--panel)] px-3">
        <span className="mr-2 font-bold tracking-tight">
          Trading<span className="text-[var(--accent)]">OS</span>
        </span>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const s = draft.trim().toUpperCase();
            if (s) selectSymbol(s);
          }}
        >
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Symbol, e.g. NQ1!"
            className="w-40 rounded bg-[var(--hover)] px-2 py-1 text-sm uppercase outline-none ring-[var(--accent)] focus:ring-1"
          />
        </form>

        <div className="flex items-center gap-0.5 border-l border-[var(--border)] pl-3">
          {INTERVALS.map((i) => (
            <button
              key={i.value}
              onClick={() => setTimeframe(i.value)}
              className={`rounded px-2 py-1 text-sm hover:bg-[var(--hover)] ${
                interval === i.value ? "text-[var(--accent)]" : "text-[var(--muted)]"
              }`}
            >
              {i.label}
            </button>
          ))}
        </div>

        <div ref={indicatorsRef} className="relative border-l border-[var(--border)] pl-3">
          <button onClick={() => setIndicatorsOpen((o) => !o)} className="rounded px-2 py-1 text-sm hover:bg-[var(--hover)]">
            ƒ Indicators
          </button>
          {indicatorsOpen && (
            <IndicatorsMenu
              stochs={stochs}
              containerRef={indicatorsRef}
              onClose={closeIndicators}
              onAdd={() => setStochs((all) => (all.length < MAX_STOCHS ? [...all, defaultStoch()] : all))}
              onLoadPreset={() => setStochs(presetStochs())}
              onEdit={editStoch}
              onRemove={removeStoch}
            />
          )}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() => setSettingsOpen(true)}
            title="Colors & chart settings"
            className="flex h-8 w-8 items-center justify-center rounded text-lg text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]"
          >
            ⚙
          </button>
          <UserMenu />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Drawing tools */}
        <nav className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-[var(--border)] bg-[var(--panel)] py-2">
          <ToolButton label="Cursor" active={tool === null} onClick={() => setTool(null)}>
            ↖
          </ToolButton>
          {TOOLS.map((t) => (
            <ToolButton
              key={t.id}
              label={`${t.label}${t.points === 2 ? " (click twice, or drag)" : ""}`}
              active={tool === t.id}
              onClick={() => setTool(tool === t.id ? null : t.id)}
            >
              <span style={{ color: tool === t.id ? undefined : (toolStyles[t.id]?.color ?? undefined) }}>{t.icon}</span>
            </ToolButton>
          ))}
          <div className="my-1 w-7 border-t border-[var(--border)]" />
          <ToolButton
            label={stayInDrawingMode ? "Stay in drawing mode: on" : "Stay in drawing mode: off"}
            active={stayInDrawingMode}
            onClick={() => setStayInDrawingMode(!stayInDrawingMode)}
          >
            🔒
          </ToolButton>
          <ToolButton
            label={`Remove all drawings on ${symbol}`}
            active={false}
            onClick={() =>
              drawings.length &&
              confirm(`Remove all ${drawings.length} drawing(s) on ${symbol}?`) &&
              saveDrawings([])
            }
          >
            🗑
          </ToolButton>
        </nav>

        {/* Charts: price on the left, Stochastics split on the right */}
        <div ref={splitRef} className="flex min-w-0 flex-1">
          <main className="relative min-w-0 flex-1">
            <div className="pointer-events-none absolute left-3 top-2 z-10 flex items-baseline gap-3 text-sm">
              <span className="font-semibold">{symbol}</span>
              <span className="text-[var(--muted)]">
                {INTERVALS.find((i) => i.value === interval)?.label} · {providerFor(symbol).label}
              </span>
              {last && (
                <span className="tabular-nums text-[var(--muted)]">
                  O {formatPrice(last.open)} H {formatPrice(last.high)} L {formatPrice(last.low)} C{" "}
                  <span style={{ color: change >= 0 ? "var(--up)" : "var(--down)" }}>{formatPrice(last.close)}</span>
                </span>
              )}
            </div>
            <PriceChart
              feed={feed}
              link={link}
              sync={split.sync}
              notice={notice}
              theme={fullTheme}
              drawings={drawings}
              onDrawingsChange={saveDrawings}
              tool={tool}
              toolStyle={toolStyle}
              stayInDrawingMode={stayInDrawingMode}
              onToolDone={toolDone}
              onToolStyleChange={rememberToolStyle}
              onLastPrice={setLast}
            />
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
                  <span className="font-medium">Stochastics</span>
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
                    feed={feed}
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

        <Watchlist symbols={watchlist} active={symbol} onSelect={selectSymbol} onChange={setWatchlist} />
      </div>

      {editing && <StochDialog initial={editing} onChange={updateStoch} onClose={() => setEditing(null)} />}
      {settingsOpen && (
        <SettingsDialog initial={fullTheme} onChange={setTheme} onClose={() => setSettingsOpen(false)} />
      )}
    </div>
  );
}

function ToolButton({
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

function IndicatorsMenu({
  stochs,
  containerRef,
  onClose,
  onAdd,
  onLoadPreset,
  onEdit,
  onRemove,
}: {
  stochs: StochConfig[];
  /** Clicks inside this element (the menu and its button) keep the menu open. */
  containerRef: React.RefObject<HTMLDivElement | null>;
  onClose: () => void;
  onAdd: () => void;
  onLoadPreset: () => void;
  onEdit: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [containerRef, onClose]);

  const full = stochs.length >= MAX_STOCHS;

  return (
    <div className="absolute left-3 top-9 z-40 w-72 rounded-md border border-[var(--border)] bg-[var(--panel)] py-2 text-sm shadow-xl">
      <div className="flex items-center justify-between px-3 py-1.5">
        <span>Stochastic</span>
        <button
          disabled={full}
          onClick={onAdd}
          title={full ? `Up to ${MAX_STOCHS} Stochastics` : "Add with TradingView defaults (14, 1, 3)"}
          className="rounded border border-[var(--border)] px-2 py-0.5 text-xs hover:bg-[var(--hover)] disabled:opacity-40"
        >
          + Add ({stochs.length}/{MAX_STOCHS})
        </button>
      </div>
      <button
        onClick={onLoadPreset}
        className="w-full px-3 py-1.5 text-left text-xs text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]"
      >
        Load my 4-Stoch setup (9·3, 14·3, 40·4, 60·10)
      </button>

      {stochs.length > 0 && (
        <>
          <div className="mx-3 my-1.5 border-t border-[var(--border)]" />
          <div className="px-3 py-1 text-[11px] uppercase tracking-wide text-[var(--muted)]">On chart</div>
          {stochs.map((s) => (
            <div key={s.id} className="flex items-center gap-2 px-3 py-1 hover:bg-[var(--hover)]">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.d.color }} />
              <span className="flex-1">
                Stoch {s.kLength} {s.kSmoothing} {s.dSmoothing}
              </span>
              <button
                title="Settings"
                onClick={() => {
                  onEdit(s.id);
                  onClose();
                }}
                className="text-[var(--muted)] hover:text-[var(--text)]"
              >
                ⚙
              </button>
              <button title="Remove" onClick={() => onRemove(s.id)} className="text-[var(--muted)] hover:text-[var(--text)]">
                ✕
              </button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
