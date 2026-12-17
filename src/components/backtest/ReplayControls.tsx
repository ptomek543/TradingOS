"use client";

import { useEffect, useRef, useState } from "react";
import { nyWall } from "@/lib/backtest/engine";
import type { RunnerState } from "@/lib/backtest/runner";
import { intervalLabel, type Interval } from "@/lib/market/types";
import { formatDateTime, tzOffset } from "@/lib/time";

const SPEEDS = [1, 2, 4, 8, 16, 32, 64, 128];
const STEPS: (Interval | null)[] = [null, "1m", "5m", "15m", "30m", "1h", "4h", "1d"];

type Props = {
  now: number;
  state: RunnerState;
  speed: number;
  step: Interval | null;
  autoStep: number;
  timeZone: string;
  onPlay: () => void;
  onPause: () => void;
  onStep: () => void;
  onSpeed: (s: number) => void;
  onStepSize: (s: Interval | null) => void;
  onJump: (t: number) => void;
};

/** Play / pause, one-bar steps, speed, replay step and "go to" for the replay clock. */
export function ReplayControls(p: Props) {
  const [goOpen, setGoOpen] = useState(false);
  return (
    <div className="flex items-center gap-1">
      <button
        onClick={p.state.playing ? p.onPause : p.onPlay}
        title={p.state.playing ? "Pause (Alt+1 or Space)" : "Play (Alt+1 or Space)"}
        className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent)] text-[var(--bg)] hover:brightness-110"
      >
        {p.state.playing ? (
          <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
            <rect x="2" y="1" width="3" height="10" rx="1" />
            <rect x="7" y="1" width="3" height="10" rx="1" />
          </svg>
        ) : (
          <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
            <path d="M3 1.5v9l7.5-4.5z" />
          </svg>
        )}
      </button>
      <button
        onClick={p.onStep}
        title="Step one bar (→ or Ctrl+Space)"
        className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]"
      >
        <svg width="14" height="12" viewBox="0 0 14 12" fill="currentColor">
          <path d="M1 1.5v9L7.5 6z" />
          <rect x="9" y="1.5" width="2.5" height="9" rx="1" />
        </svg>
      </button>
      <select
        value={p.speed}
        onChange={(e) => p.onSpeed(Number(e.target.value))}
        title="Speed: bars per second (Alt+2 / Alt+3)"
        className="h-8 rounded-lg bg-transparent px-1 text-xs text-[var(--muted)] outline-none hover:bg-[var(--hover)]"
      >
        {SPEEDS.map((s) => (
          <option key={s} value={s}>
            {s}×
          </option>
        ))}
      </select>
      <select
        value={p.step ?? ""}
        onChange={(e) => p.onStepSize((e.target.value || null) as Interval | null)}
        title="Replay step: how far each bar of playback moves the clock"
        className="h-8 rounded-lg bg-transparent px-1 text-xs text-[var(--muted)] outline-none hover:bg-[var(--hover)]"
      >
        {STEPS.map((s) => (
          <option key={s ?? "auto"} value={s ?? ""}>
            {s ? `Step ${intervalLabel(s)}` : `Step: chart (${intervalLabel(`${p.autoStep / 60}m`)})`}
          </option>
        ))}
      </select>
      <div className="relative">
        <button
          onClick={() => setGoOpen((v) => !v)}
          title="Skip ahead (Shift+Y next day, Shift+N New York open)"
          className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]"
        >
          Go to ▾
        </button>
        {goOpen && <GoToMenu now={p.now} timeZone={p.timeZone} onJump={p.onJump} onClose={() => setGoOpen(false)} />}
      </div>
      <div className="ml-1 flex flex-col leading-tight">
        <span className="text-xs font-medium tabular-nums">{formatDateTime(p.now * 1000, p.timeZone)}</span>
        <span className="text-[10px] text-[var(--muted)]">
          {p.state.loading ? "Loading bars…" : p.state.message ?? weekday(p.now, p.timeZone)}
        </span>
      </div>
    </div>
  );
}

const weekday = (t: number, tz: string) =>
  new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: tz === "local" ? undefined : tz }).format(new Date(t * 1000));

/** Next time New York's clock reads hh:mm (weekdays only), after `now`. */
export function nextNyTime(now: number, hh: number, mm: number, weekdaysOnly = true) {
  const wall = nyWall(now);
  let day = Math.floor(wall / 86400) * 86400;
  for (let i = 0; i < 10; i++, day += 86400) {
    const targetWall = day + hh * 3600 + mm * 60;
    if (targetWall <= wall) continue;
    const dow = (Math.floor(targetWall / 86400) + 3) % 7; // Monday = 0
    if (weekdaysOnly && dow >= 5) continue;
    // Convert the New York wall time back to UTC (offset at that moment).
    let t = targetWall - tzOffset(now, "America/New_York");
    t = targetWall - tzOffset(t, "America/New_York");
    return t;
  }
  return now + 86400;
}

/** The next CME session open: 6 PM ET, Sunday to Thursday. */
export function nextSessionOpen(now: number) {
  const wall = nyWall(now);
  let day = Math.floor(wall / 86400) * 86400;
  for (let i = 0; i < 10; i++, day += 86400) {
    const targetWall = day + 18 * 3600;
    if (targetWall <= wall) continue;
    const dow = (Math.floor(targetWall / 86400) + 3) % 7;
    if (dow === 4 || dow === 5) continue; // no Friday / Saturday evening open
    let t = targetWall - tzOffset(now, "America/New_York");
    t = targetWall - tzOffset(t, "America/New_York");
    return t;
  }
  return now + 86400;
}

function GoToMenu({ now, timeZone, onJump, onClose }: { now: number; timeZone: string; onJump: (t: number) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [custom, setCustom] = useState(() => toLocalInput(now + 86400, timeZone));
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [onClose]);
  const go = (t: number) => {
    onJump(t);
    onClose();
  };
  const items: [string, number][] = [
    ["Next session open (6:00 PM ET)", nextSessionOpen(now)],
    ["Asia open (8:00 PM ET)", nextNyTime(now, 20, 0, false)],
    ["London open (3:00 AM ET)", nextNyTime(now, 3, 0)],
    ["New York open (9:30 AM ET)", nextNyTime(now, 9, 30)],
    ["New York close (4:00 PM ET)", nextNyTime(now, 16, 0)],
    ["+1 hour", now + 3600],
    ["+1 day", now + 86400],
    ["+1 week", now + 7 * 86400],
  ];
  return (
    <div ref={ref} className="absolute left-0 top-9 z-40 w-72 rounded-xl border border-[var(--border)] bg-[var(--panel)] py-1 text-sm shadow-2xl">
      {items.map(([label, t]) => (
        <button key={label} onClick={() => go(t)} className="flex w-full justify-between px-3 py-1.5 text-left hover:bg-[var(--hover)]">
          <span>{label}</span>
          <span className="text-xs text-[var(--muted)]">{formatDateTime(t * 1000, timeZone).replace(/,? \d{4}/, "")}</span>
        </button>
      ))}
      <form
        className="flex gap-1 border-t border-[var(--border)] p-2"
        onSubmit={(e) => {
          e.preventDefault();
          const t = fromLocalInput(custom, timeZone);
          if (t > now) go(t);
        }}
      >
        <input
          type="datetime-local"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          className="h-7 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-1 text-xs outline-none"
        />
        <button className="rounded-lg bg-[var(--accent)] px-2 text-xs text-[var(--bg)]">Go</button>
      </form>
      <p className="px-3 pb-1.5 text-[11px] text-[var(--muted)]">With open trades or orders, skipping plays every bar on the way.</p>
    </div>
  );
}

/** "2026-12-01T09:30" in `tz` for a unix time. */
export function toLocalInput(t: number, tz: string) {
  const wall = t + tzOffset(t, tz);
  return new Date(wall * 1000).toISOString().slice(0, 16);
}

/** Unix time for a "2026-12-01T09:30" wall-clock time in `tz`. */
export function fromLocalInput(v: string, tz: string) {
  const wall = Date.parse(`${v}:00Z`) / 1000;
  if (!isFinite(wall)) return NaN;
  let t = wall - tzOffset(wall, tz);
  t = wall - tzOffset(t, tz);
  return t;
}
