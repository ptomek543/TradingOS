"use client";

import { useEffect, useRef, useState } from "react";
import { TOOL_GROUPS, toolInfo, type DrawStyle, type DrawTool, type MagnetMode } from "@/lib/drawings";
import { CursorIcon, LockIcon, MagnetIcon, ToolIcon, TrashIcon, UndoIcon } from "./ToolIcons";

type Props = {
  tool: DrawTool | null;
  onTool: (t: DrawTool | null) => void;
  toolStyles: Partial<Record<DrawTool, DrawStyle>>;
  /** Last tool used in each group, shown on the group's button. */
  groupPicks: Record<string, DrawTool>;
  onGroupPick: (group: string, tool: DrawTool) => void;
  magnet: MagnetMode;
  onMagnet: (m: MagnetMode) => void;
  stayInDrawingMode: boolean;
  onStayInDrawingMode: (on: boolean) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onClearDrawings: () => void;
  symbol: string;
};

const NEXT_MAGNET: Record<MagnetMode, MagnetMode> = { off: "weak", weak: "strong", strong: "off" };
const MAGNET_LABEL: Record<MagnetMode, string> = {
  off: "Magnet: off",
  weak: "Weak magnet: snaps to open/high/low/close when close",
  strong: "Strong magnet: always snaps to open/high/low/close",
};

/** Left drawing dock: a floating capsule of tools; a group's dot opens the rest of its tools. */
export function ToolBar(p: Props) {
  const [flyout, setFlyout] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!flyout) return;
    const onDown = (e: MouseEvent) => {
      if (!navRef.current?.contains(e.target as Node)) setFlyout(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFlyout(null);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [flyout]);

  return (
    <nav ref={navRef} className="dock card relative z-30 flex w-[52px] shrink-0 flex-col items-center gap-0.5 self-start p-1.5">
      <ToolButton label="Cursor" active={p.tool === null} onClick={() => p.onTool(null)}>
        <CursorIcon />
      </ToolButton>
      <Divider />

      {TOOL_GROUPS.map((g) => {
        const current = g.tools.includes(p.tool as DrawTool) ? (p.tool as DrawTool) : (p.groupPicks[g.id] ?? g.tools[0]);
        const info = toolInfo(current);
        const active = p.tool !== null && g.tools.includes(p.tool);
        const more = g.tools.length > 1;
        return (
          <div key={g.id} className="relative">
            <ToolButton
              label={info.label}
              hint={info.hint ?? (info.clicks === 2 ? "Click twice, or drag" : undefined)}
              active={active}
              onClick={() => p.onTool(p.tool === current ? null : current)}
              onContextMenu={more ? () => setFlyout(flyout === g.id ? null : g.id) : undefined}
            >
              <ToolIcon tool={current} />
            </ToolButton>
            {more && (
              <button
                title={`All ${g.label.toLowerCase()}`}
                onClick={() => setFlyout(flyout === g.id ? null : g.id)}
                className={`absolute -right-0.5 top-1/2 flex h-5 w-2.5 -translate-y-1/2 items-center justify-center rounded-full transition-all hover:bg-[var(--hover)] ${
                  flyout === g.id ? "opacity-100" : "opacity-60 hover:opacity-100"
                }`}
              >
                <svg viewBox="0 0 4 8" width={4} height={8} fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" aria-hidden>
                  <path d="M1 1l2 3-2 3" />
                </svg>
              </button>
            )}
            {flyout === g.id && (
              <div className="glass pop-in absolute left-[calc(100%+12px)] top-0 z-50 w-56 rounded-2xl border border-[var(--border)] p-1.5 shadow-[0_18px_50px_rgba(0,0,0,0.5)]">
                <div className="px-2.5 pb-1 pt-1 text-[11px] font-semibold text-[var(--muted)]">{g.label}</div>
                {g.tools.map((t) => (
                  <button
                    key={t}
                    onClick={() => {
                      p.onGroupPick(g.id, t);
                      p.onTool(t);
                      setFlyout(null);
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-[13px] font-semibold transition-colors ${
                      p.tool === t ? "bg-[var(--text)] text-[var(--bg)]" : "hover:bg-[var(--hover)]"
                    }`}
                  >
                    <ToolIcon tool={t} />
                    {toolInfo(t).label}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}

      <Divider />
      <ToolButton label={MAGNET_LABEL[p.magnet]} active={p.magnet !== "off"} onClick={() => p.onMagnet(NEXT_MAGNET[p.magnet])}>
        <MagnetIcon mode={p.magnet} />
      </ToolButton>
      <ToolButton
        label={p.stayInDrawingMode ? "Keep drawing: on" : "Keep drawing: off"}
        hint="Stay on the tool after each drawing"
        active={p.stayInDrawingMode}
        onClick={() => p.onStayInDrawingMode(!p.stayInDrawingMode)}
      >
        <LockIcon locked={p.stayInDrawingMode} />
      </ToolButton>
      <Divider />
      <ToolButton label="Undo" hint="Ctrl+Z" active={false} disabled={!p.canUndo} onClick={p.onUndo}>
        <UndoIcon />
      </ToolButton>
      <ToolButton label="Redo" hint="Ctrl+Y" active={false} disabled={!p.canRedo} onClick={p.onRedo}>
        <UndoIcon redo />
      </ToolButton>
      <ToolButton label="Remove all drawings" hint={p.symbol.replace("1!", "")} active={false} danger onClick={p.onClearDrawings}>
        <TrashIcon />
      </ToolButton>
    </nav>
  );
}

function ToolButton({
  label,
  hint,
  active,
  disabled,
  danger,
  onClick,
  onContextMenu,
  children,
}: {
  label: string;
  hint?: string;
  active: boolean;
  disabled?: boolean;
  danger?: boolean;
  onClick: () => void;
  onContextMenu?: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      aria-label={label}
      onClick={onClick}
      onContextMenu={
        onContextMenu &&
        ((e) => {
          e.preventDefault();
          onContextMenu();
        })
      }
      disabled={disabled}
      className={`dock-btn group relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl disabled:opacity-25 ${
        active
          ? "bg-[var(--text)] text-[var(--bg)] shadow-[0_2px_10px_rgba(0,0,0,0.35)]"
          : `text-[var(--muted)] hover:bg-[var(--hover)] ${danger ? "hover:text-[#ff453a]" : "hover:text-[var(--text)]"}`
      }`}
    >
      {children}
      <span className="dock-tip">
        {label}
        {hint && <span className="ml-1.5 font-medium opacity-55">{hint}</span>}
      </span>
    </button>
  );
}

const Divider = () => <div className="my-1 h-px w-6 shrink-0 rounded-full bg-[var(--border)]" />;
