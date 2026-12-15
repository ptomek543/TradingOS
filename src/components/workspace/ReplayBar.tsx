"use client";

import { useSyncExternalStore } from "react";
import type { ReplayFeed } from "@/lib/market/feed";
import { formatDateTime } from "@/lib/time";

const SPEEDS = [0.5, 1, 2, 3, 5, 10];

/** Bar replay controls, floating over the bottom of the chart being replayed. */
export function ReplayBar({
  replay,
  picking,
  onJump,
  onExit,
  timeZone,
}: {
  replay: ReplayFeed | null;
  picking: boolean;
  onJump: () => void;
  onExit: () => void;
  timeZone: string;
}) {
  const state = useSyncExternalStore(
    (fn) => replay?.onState(fn) ?? (() => {}),
    () => (replay ? `${replay.playing}|${replay.speed}|${replay.atEnd}|${replay.data.length}` : ""),
    () => "",
  );
  const [playing, speed, atEnd] = state.split("|");
  const last = replay?.data.at(-1);

  return (
    <div className="absolute bottom-10 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-sm shadow-xl">
      <span className="px-1 font-medium text-[var(--accent)]">Replay</span>
      {picking || !replay ? (
        <span className="px-2 text-[var(--muted)]">Click a bar to start from it (Esc to cancel)</span>
      ) : (
        <>
          <ReplayButton
            title={playing === "true" ? "Pause" : "Play"}
            disabled={atEnd === "true"}
            onClick={() => (replay.playing ? replay.pause() : replay.play())}
          >
            {playing === "true" ? "❚❚" : "▶"}
          </ReplayButton>
          <ReplayButton title="Forward one bar (Shift+→)" disabled={atEnd === "true"} onClick={() => replay.step()}>
            ⏭
          </ReplayButton>
          <select
            title="Bars per second"
            value={speed}
            onChange={(e) => replay.setSpeed(Number(e.target.value))}
            className="h-7 rounded bg-[var(--hover)] px-1 text-xs outline-none"
          >
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s}x
              </option>
            ))}
          </select>
          <ReplayButton title="Pick a new start bar" onClick={onJump}>
            ⤺ Jump to
          </ReplayButton>
          {last && (
            <span className="px-2 text-xs tabular-nums text-[var(--muted)]">
              {formatDateTime(last.time * 1000, timeZone)}
              {atEnd === "true" ? " · live edge" : ""}
            </span>
          )}
        </>
      )}
      <ReplayButton title="Exit replay" onClick={onExit}>
        ✕
      </ReplayButton>
    </div>
  );
}

function ReplayButton({
  title,
  disabled,
  onClick,
  children,
}: {
  title: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      title={title}
      disabled={disabled}
      onClick={onClick}
      className="flex h-7 min-w-7 items-center justify-center rounded px-1.5 hover:bg-[var(--hover)] disabled:opacity-30"
    >
      {children}
    </button>
  );
}
