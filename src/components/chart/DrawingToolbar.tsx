"use client";

import { ColorInput, Select } from "@/components/ui/controls";
import { toolInfo, type DrawStyle, type Drawing, type LineStyleName } from "@/lib/drawings";

type Props = {
  drawing: Drawing;
  onChange: (patch: Partial<Drawing>) => void;
  onDelete: () => void;
  /** Lines only: create a price alert that follows this drawing. */
  /** Long/short position: open the order ticket filled from it. */
  onPlaceOrder?: (x: number, y: number) => void;
};

const WIDTHS = [1, 2, 3, 4].map((w) => ({ value: w as DrawStyle["width"], label: `${w}px` }));
const LINE_STYLES: { value: LineStyleName; label: string }[] = [
  { value: "solid", label: "━ Solid" },
  { value: "dashed", label: "╍ Dashed" },
  { value: "dotted", label: "┅ Dotted" },
];
const FONT_SIZES = [10, 12, 14, 16, 20, 24, 28, 36].map((s) => ({ value: s, label: `${s}` }));

/** Floating style bar for the selected drawing (like TradingView's). */
export function DrawingToolbar({ drawing, onChange, onDelete, onPlaceOrder }: Props) {
  const s = drawing.style;
  const style = (patch: Partial<DrawStyle>) => onChange({ style: { ...s, ...patch } });
  const tool = drawing.tool;
  const position = tool === "long" || tool === "short";
  const hasFill = tool === "rect" || tool === "fib" || tool === "measure" || tool === "channel" || position;
  const hasLine = tool !== "text" && !position;

  return (
    <div
      className="absolute left-1/2 top-9 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel)] px-2 py-1.5 text-xs shadow-xl"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <span className="px-1 text-[var(--muted)]">{toolInfo(tool).label}</span>

      <ColorInput
        title={tool === "text" ? "Text color" : position ? "Profit zone color" : "Line color"}
        value={s.color}
        onChange={(color) => style({ color })}
      />

      {hasLine && (
        <>
          <Select title="Line width" value={s.width} options={WIDTHS} onChange={(width) => style({ width })} />
          <Select title="Line style" value={s.lineStyle} options={LINE_STYLES} onChange={(lineStyle) => style({ lineStyle })} />
        </>
      )}

      {hasFill && (
        <>
          {tool !== "measure" && (
            <ColorInput
              title={position ? "Stop zone color" : "Fill color"}
              value={s.fillColor}
              onChange={(fillColor) => style({ fillColor })}
            />
          )}
          <label className="flex items-center gap-1 text-[var(--muted)]" title="Fill opacity">
            Fill
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(s.fillOpacity * 100)}
              onChange={(e) => style({ fillOpacity: Number(e.target.value) / 100 })}
              className="w-16 accent-[var(--accent)]"
            />
          </label>
        </>
      )}

      {(tool === "hline" || tool === "hray" || tool === "fib") && (
        <label className="flex cursor-pointer items-center gap-1 text-[var(--muted)]">
          <input
            type="checkbox"
            checked={s.showLabels}
            onChange={(e) => style({ showLabels: e.target.checked })}
            className="accent-[var(--accent)]"
          />
          Prices
        </label>
      )}

      {tool === "text" && (
        <>
          <input
            autoFocus
            value={drawing.text ?? ""}
            onChange={(e) => onChange({ text: e.target.value })}
            placeholder="Text"
            className="h-8 w-40 rounded-lg border border-[var(--border)] bg-transparent px-2 text-sm outline-none focus:border-[var(--accent)]"
          />
          <Select title="Font size" value={s.fontSize} options={FONT_SIZES} onChange={(fontSize) => style({ fontSize })} />
        </>
      )}

      {onPlaceOrder && position && (
        <button
          title="Open the order ticket with this entry, stop and target"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            onPlaceOrder(r.left, r.bottom + 8);
          }}
          className="flex h-8 items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 text-sm font-medium text-[var(--bg)] hover:brightness-110"
        >
          Place order
        </button>
      )}

      <button
        title="Delete (Del)"
        onClick={onDelete}
        className="ml-1 flex h-8 w-8 items-center justify-center rounded-lg text-base text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[#ff453a]"
      >
        🗑
      </button>
    </div>
  );
}
