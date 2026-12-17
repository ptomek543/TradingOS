"use client";

import { useEffect, useRef, useState } from "react";
import { CHART_TYPES, GRIDS, type ChartType, type GridKind, type SavedLayout } from "@/lib/layout";
import {
  INTERVAL_GROUPS,
  intervalLabel,
  intervalSeconds,
  isInterval,
  normalizeInterval,
  type Interval,
} from "@/lib/market/types";
import { MAX_STOCHS, type StochConfig } from "@/lib/settings";

/** A button that opens a menu below it; clicks outside close it. */
export function Dropdown({
  label,
  title,
  width = "w-64",
  align = "left",
  children,
}: {
  label: React.ReactNode;
  title?: string;
  width?: string;
  align?: "left" | "right";
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        title={title}
        onClick={() => setOpen((o) => !o)}
        className={`flex h-8 items-center gap-1 rounded-lg px-2 text-sm hover:bg-[var(--hover)] ${open ? "bg-[var(--hover)]" : ""}`}
      >
        {label}
      </button>
      {open && (
        <div
          className={`absolute top-9 z-40 ${width} ${align === "right" ? "right-0" : "left-0"} rounded-xl border border-[var(--border)] bg-[var(--panel)] py-1.5 text-sm shadow-xl`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function MenuHeader({ children }: { children: React.ReactNode }) {
  return <div className="px-3 pb-1 pt-2 text-[11px] uppercase tracking-wide text-[var(--muted)]">{children}</div>;
}

const UNITS = [
  { value: "s", label: "seconds" },
  { value: "m", label: "minutes" },
  { value: "h", label: "hours" },
  { value: "d", label: "days" },
  { value: "w", label: "weeks" },
];

/** Favorite timeframes as buttons, plus a menu with every timeframe and a custom one. */
export function IntervalPicker({
  value,
  favorites,
  onChange,
  onFavoritesChange,
}: {
  value: Interval;
  favorites: Interval[];
  onChange: (iv: Interval) => void;
  onFavoritesChange: (ivs: Interval[]) => void;
}) {
  const [count, setCount] = useState("2");
  const [unit, setUnit] = useState("h");
  const sorted = (ivs: Interval[]) => [...ivs].sort((a, b) => intervalSeconds(a) - intervalSeconds(b));
  const toggleFav = (iv: Interval) =>
    onFavoritesChange(favorites.includes(iv) ? favorites.filter((f) => f !== iv) : sorted([...favorites, iv]));
  const custom = normalizeInterval(`${Number(count)}${unit}`);
  const shown = favorites.includes(value) ? favorites : sorted([...favorites, value]);

  return (
    <div className="flex items-center gap-0.5">
      {shown.map((iv) => (
        <button
          key={iv}
          onClick={() => onChange(iv)}
          className={`rounded-lg px-1.5 py-1 text-sm hover:bg-[var(--hover)] ${
            value === iv ? "text-[var(--accent)]" : "text-[var(--muted)]"
          }`}
        >
          {intervalLabel(iv)}
        </button>
      ))}
      <Dropdown label={<span className="text-[var(--muted)]">▾</span>} title="All timeframes" width="w-56">
        {(close) => (
          <div className="max-h-[70vh] overflow-y-auto">
            {INTERVAL_GROUPS.map((g) => (
              <div key={g.label}>
                <MenuHeader>{g.label}</MenuHeader>
                {g.intervals.map((iv) => (
                  <div key={iv} className="group flex items-center hover:bg-[var(--hover)]">
                    <button
                      onClick={() => {
                        onChange(iv);
                        close();
                      }}
                      className={`flex-1 px-3 py-1 text-left ${value === iv ? "text-[var(--accent)]" : ""}`}
                    >
                      {longLabel(iv)}
                    </button>
                    <FavStar on={favorites.includes(iv)} onClick={() => toggleFav(iv)} />
                  </div>
                ))}
              </div>
            ))}
            {favorites
              .filter((f) => !INTERVAL_GROUPS.some((g) => g.intervals.includes(f)))
              .map((iv) => (
                <div key={iv} className="group flex items-center hover:bg-[var(--hover)]">
                  <button
                    onClick={() => {
                      onChange(iv);
                      close();
                    }}
                    className="flex-1 px-3 py-1 text-left"
                  >
                    {longLabel(iv)} <span className="text-[var(--muted)]">(custom)</span>
                  </button>
                  <FavStar on onClick={() => toggleFav(iv)} />
                </div>
              ))}
            <MenuHeader>Custom</MenuHeader>
            <form
              className="flex items-center gap-1.5 px-3 pb-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!isInterval(custom)) return;
                if (!favorites.includes(custom)) onFavoritesChange(sorted([...favorites, custom]));
                onChange(custom);
                close();
              }}
            >
              <input
                value={count}
                onChange={(e) => setCount(e.target.value.replace(/\D/g, "").slice(0, 4))}
                className="w-12 rounded-lg bg-[var(--hover)] px-2 py-1 outline-none ring-[var(--accent)] focus:ring-1"
              />
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="flex-1 rounded-lg bg-[var(--hover)] px-1 py-1 outline-none"
              >
                {UNITS.map((u) => (
                  <option key={u.value} value={u.value}>
                    {u.label}
                  </option>
                ))}
              </select>
              <button
                disabled={!isInterval(custom)}
                className="rounded-lg bg-[var(--accent)] px-2 py-1 text-xs text-[var(--bg)] disabled:opacity-40"
              >
                Add
              </button>
            </form>
          </div>
        )}
      </Dropdown>
    </div>
  );
}

function FavStar({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button
      title={on ? "Remove from favorites" : "Add to favorites"}
      onClick={onClick}
      className={`px-3 ${on ? "text-[#f7a600]" : "text-[var(--muted)] opacity-0 group-hover:opacity-100"}`}
    >
      {on ? "★" : "☆"}
    </button>
  );
}

function longLabel(iv: Interval) {
  const m = /^(\d+)([smhdw])$/.exec(iv);
  if (!m) return iv;
  const n = Number(m[1]);
  const unit = { s: "second", m: "minute", h: "hour", d: "day", w: "week" }[m[2] as "s"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

export function ChartTypeMenu({ value, onChange }: { value: ChartType; onChange: (t: ChartType) => void }) {
  const cur = CHART_TYPES.find((t) => t.value === value) ?? CHART_TYPES[0];
  return (
    <Dropdown label={<span title={cur.label}>{cur.icon}</span>} title="Chart type" width="w-48">
      {(close) =>
        CHART_TYPES.map((t) => (
          <button
            key={t.value}
            onClick={() => {
              onChange(t.value);
              close();
            }}
            className={`flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--hover)] ${
              t.value === value ? "text-[var(--accent)]" : ""
            }`}
          >
            <span className="w-5 text-center">{t.icon}</span>
            {t.label}
          </button>
        ))
      }
    </Dropdown>
  );
}

export function StochMenu({
  stochs,
  onAdd,
  onLoadPreset,
  onEdit,
  onRemove,
}: {
  stochs: StochConfig[];
  onAdd: () => void;
  onLoadPreset: () => void;
  onEdit: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const full = stochs.length >= MAX_STOCHS;
  return (
    <Dropdown label="ƒ Indicators" width="w-72">
      {(close) => (
        <>
          <div className="flex items-center justify-between px-3 py-1.5">
            <span>Stochastic</span>
            <button
              disabled={full}
              onClick={onAdd}
              title={full ? `Up to ${MAX_STOCHS} Stochastics` : "Add with TradingView defaults (14, 1, 3)"}
              className="rounded-lg border border-[var(--border)] px-2 py-0.5 text-xs hover:bg-[var(--hover)] disabled:opacity-40"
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
              <MenuHeader>On chart</MenuHeader>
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
                      close();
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
        </>
      )}
    </Dropdown>
  );
}

const GRID_ICONS: Record<GridKind, string> = { "1": "▢", "2v": "◫", "2h": "⊟", "3v": "▥", "3": "◧", "4": "⊞" };

export function LayoutMenu({
  grid,
  crosshairSync,
  intervalSync,
  timeSync,
  saved,
  onGrid,
  onCrosshairSync,
  onIntervalSync,
  onTimeSync,
  onSave,
  onLoad,
  onRename,
  onDelete,
}: {
  grid: GridKind;
  crosshairSync: boolean;
  intervalSync: boolean;
  timeSync: boolean;
  saved: SavedLayout[];
  onGrid: (g: GridKind) => void;
  onCrosshairSync: (on: boolean) => void;
  onIntervalSync: (on: boolean) => void;
  onTimeSync: (on: boolean) => void;
  onSave: (name: string) => void;
  onLoad: (l: SavedLayout) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
}) {
  const [name, setName] = useState("");
  return (
    <Dropdown label={<span>{GRID_ICONS[grid]} Layout</span>} title="Chart grid and saved layouts" width="w-72" align="right">
      {(close) => (
        <>
          <MenuHeader>Charts</MenuHeader>
          <div className="flex gap-1 px-3 pb-1">
            {GRIDS.map((g) => (
              <button
                key={g.value}
                title={g.label}
                onClick={() => onGrid(g.value)}
                className={`flex h-8 w-10 items-center justify-center rounded-lg border text-lg ${
                  grid === g.value
                    ? "border-[var(--accent)] text-[var(--accent)]"
                    : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                {GRID_ICONS[g.value]}
              </button>
            ))}
          </div>
          <MenuHeader>Sync between charts</MenuHeader>
          {(
            [
              [intervalSync, onIntervalSync, "Timeframe", "Changing one chart's timeframe changes them all"],
              [timeSync, onTimeSync, "Time (scroll)", "Scrolling one chart scrolls the others to the same dates"],
              [crosshairSync, onCrosshairSync, "Crosshair", "Show the crosshair on every chart"],
            ] as const
          ).map(([on, set, label, hint]) => (
            <label key={label} title={hint} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[var(--muted)]">
              <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="accent-[var(--accent)]" />
              {label}
            </label>
          ))}

          <div className="mx-3 my-1.5 border-t border-[var(--border)]" />
          <MenuHeader>Saved layouts</MenuHeader>
          <form
            className="flex gap-1.5 px-3 pb-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              onSave(name.trim());
              setName("");
            }}
          >
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Save current layout as…"
              className="min-w-0 flex-1 rounded-lg bg-[var(--hover)] px-2 py-1 outline-none ring-[var(--accent)] focus:ring-1"
            />
            <button disabled={!name.trim()} className="rounded-lg bg-[var(--accent)] px-2 text-xs text-[var(--bg)] disabled:opacity-40">
              Save
            </button>
          </form>
          {!saved.length && <p className="px-3 pb-2 text-xs text-[var(--muted)]">No saved layouts yet.</p>}
          {saved.map((l) => (
            <div key={l.id} className="group flex items-center gap-1 px-3 py-1 hover:bg-[var(--hover)]">
              <button
                onClick={() => {
                  onLoad(l);
                  close();
                }}
                className="min-w-0 flex-1 truncate text-left"
                title={`Load "${l.name}" (saved ${new Date(l.savedAt).toLocaleString()})`}
              >
                {l.name}
                <span className="ml-2 text-xs text-[var(--muted)]">
                  {l.layout.cells.map((c) => c.symbol).join(", ")}
                </span>
              </button>
              <button
                title="Overwrite with the current layout"
                onClick={() => onSave(l.name)}
                className="text-xs text-[var(--muted)] opacity-0 hover:text-[var(--text)] group-hover:opacity-100"
              >
                ⤓
              </button>
              <button
                title="Rename"
                onClick={() => {
                  const n = prompt("Rename layout", l.name);
                  if (n?.trim()) onRename(l.id, n.trim());
                }}
                className="text-xs text-[var(--muted)] opacity-0 hover:text-[var(--text)] group-hover:opacity-100"
              >
                ✎
              </button>
              <button
                title="Delete"
                onClick={() => confirm(`Delete layout "${l.name}"?`) && onDelete(l.id)}
                className="text-xs text-[var(--muted)] opacity-0 hover:text-[var(--text)] group-hover:opacity-100"
              >
                ✕
              </button>
            </div>
          ))}
        </>
      )}
    </Dropdown>
  );
}
