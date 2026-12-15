"use client";

import { useEffect, useRef, useState } from "react";
import { TOOL_GROUPS, toolInfo, type DrawStyle, type DrawTool, type MagnetMode } from "@/lib/drawings";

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

/** Left drawing toolbar, grouped like TradingView's (a group's arrow opens its tools). */
export function ToolBar(p: Props) {
  const [flyout, setFlyout] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!flyout) return;
    const onDown = (e: MouseEvent) => {
      if (!navRef.current?.contains(e.target as Node)) setFlyout(null);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [flyout]);

  return (
    <nav
      ref={navRef}
      className="relative flex w-12 shrink-0 flex-col items-center gap-1 overflow-y-auto overflow-x-visible border-r border-[var(--border)] bg-[var(--panel)] py-2"
    >
      <ToolButton label="Cursor" active={p.tool === null} onClick={() => p.onTool(null)}>
        ↖
      </ToolButton>

      {TOOL_GROUPS.map((g) => {
        const current = g.tools.includes(p.tool as DrawTool) ? (p.tool as DrawTool) : (p.groupPicks[g.id] ?? g.tools[0]);
        const info = toolInfo(current);
        const active = p.tool !== null && g.tools.includes(p.tool);
        return (
          <div key={g.id} className="relative">
            <ToolButton
              label={`${info.label}${info.hint ? ` (${info.hint})` : info.clicks === 2 ? " (click twice, or drag)" : ""}`}
              active={active}
              onClick={() => p.onTool(p.tool === current ? null : current)}
            >
              <span style={{ color: active ? undefined : (p.toolStyles[current]?.color ?? undefined) }}>{info.icon}</span>
            </ToolButton>
            {g.tools.length > 1 && (
              <button
                title={`More ${g.label.toLowerCase()}`}
                onClick={() => setFlyout(flyout === g.id ? null : g.id)}
                className="absolute -right-1 bottom-0 flex h-4 w-3 items-center justify-center text-[8px] text-[var(--muted)] hover:text-[var(--text)]"
              >
                ▸
              </button>
            )}
            {flyout === g.id && (
              <div className="fixed z-50 ml-11 -mt-9 w-52 rounded-md border border-[var(--border)] bg-[var(--panel)] py-1 text-sm shadow-xl">
                <div className="px-3 pb-1 pt-1 text-[11px] uppercase tracking-wide text-[var(--muted)]">{g.label}</div>
                {g.tools.map((t) => (
                  <button
                    key={t}
                    onClick={() => {
                      p.onGroupPick(g.id, t);
                      p.onTool(t);
                      setFlyout(null);
                    }}
                    className={`flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--hover)] ${
                      p.tool === t ? "text-[var(--accent)]" : ""
                    }`}
                  >
                    <span className="w-5 text-center">{toolInfo(t).icon}</span>
                    {toolInfo(t).label}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}

      <div className="my-1 w-7 shrink-0 border-t border-[var(--border)]" />
      <ToolButton label={MAGNET_LABEL[p.magnet]} active={p.magnet !== "off"} onClick={() => p.onMagnet(NEXT_MAGNET[p.magnet])}>
        <span className="relative">
          🧲
          {p.magnet === "strong" && <span className="absolute -bottom-1 -right-1.5 text-[9px] font-bold">S</span>}
        </span>
      </ToolButton>
      <ToolButton
        label={p.stayInDrawingMode ? "Stay in drawing mode: on" : "Stay in drawing mode: off"}
        active={p.stayInDrawingMode}
        onClick={() => p.onStayInDrawingMode(!p.stayInDrawingMode)}
      >
        🔒
      </ToolButton>
      <ToolButton label="Undo (Ctrl+Z)" active={false} disabled={!p.canUndo} onClick={p.onUndo}>
        ↶
      </ToolButton>
      <ToolButton label="Redo (Ctrl+Y)" active={false} disabled={!p.canRedo} onClick={p.onRedo}>
        ↷
      </ToolButton>
      <ToolButton label={`Remove all drawings on ${p.symbol}`} active={false} onClick={p.onClearDrawings}>
        🗑
      </ToolButton>
    </nav>
  );
}

function ToolButton({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded text-lg hover:bg-[var(--hover)] disabled:opacity-30 disabled:hover:bg-transparent ${
        active ? "bg-[var(--hover)] text-[var(--accent)]" : "text-[var(--muted)]"
      }`}
    >
      {children}
    </button>
  );
}
