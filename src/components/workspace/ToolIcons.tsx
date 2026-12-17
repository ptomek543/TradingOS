import type { ReactNode } from "react";
import type { DrawTool } from "@/lib/drawings";

/*
 * Toolbar icons in the spirit of SF Symbols: one even stroke, round caps and
 * joins, solid dots for the points you click, no extra decoration. They draw
 * in the current text color, so the active (light) button just flips them.
 */

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={20}
      height={20}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

const Dot = ({ x, y }: { x: number; y: number }) => <circle cx={x} cy={y} r={2.1} fill="currentColor" stroke="none" />;

const DRAW_ICONS: Record<DrawTool, () => ReactNode> = {
  trendline: () => (
    <Svg>
      <path d="M6 18L18 6" />
      <Dot x={6} y={18} />
      <Dot x={18} y={6} />
    </Svg>
  ),
  ray: () => (
    <Svg>
      <path d="M6 18L19.5 4.5" />
      <path d="M14.5 4.5h5v5" />
      <Dot x={6} y={18} />
    </Svg>
  ),
  hray: () => (
    <Svg>
      <path d="M6 12h14" />
      <path d="M16.5 8.5L20 12l-3.5 3.5" />
      <Dot x={6} y={12} />
    </Svg>
  ),
  hline: () => (
    <Svg>
      <path d="M3 12h18" />
      <Dot x={12} y={12} />
    </Svg>
  ),
  vline: () => (
    <Svg>
      <path d="M12 3v18" />
      <Dot x={12} y={12} />
    </Svg>
  ),
  arrow: () => (
    <Svg>
      <path d="M6.5 17.5L17.5 6.5" />
      <path d="M9 6.5h8.5V15" />
    </Svg>
  ),
  channel: () => (
    <Svg>
      <path d="M4 14L14 4" />
      <path d="M10 20L20 10" />
      <path d="M7 17l10-10" opacity={0.35} strokeDasharray="0.5 3" />
    </Svg>
  ),
  fib: () => (
    <Svg>
      <path d="M4 5h16" />
      <path d="M4 10h12" />
      <path d="M4 14.5h9" />
      <path d="M4 19h16" />
    </Svg>
  ),
  rect: () => (
    <Svg>
      <rect x={4.5} y={5.5} width={15} height={13} rx={3.5} />
    </Svg>
  ),
  text: () => (
    <Svg>
      <path d="M5.5 7V5.5h13V7" />
      <path d="M12 5.5v13" />
      <path d="M9.5 18.5h5" />
    </Svg>
  ),
  long: () => (
    <Svg>
      <rect x={3.5} y={3.5} width={17} height={17} rx={5} />
      <path d="M9 15l6-6" />
      <path d="M10 9h5v5" />
    </Svg>
  ),
  short: () => (
    <Svg>
      <rect x={3.5} y={3.5} width={17} height={17} rx={5} />
      <path d="M9 9l6 6" />
      <path d="M15 10v5h-5" />
    </Svg>
  ),
  measure: () => (
    <Svg>
      <rect x={2.5} y={8} width={19} height={8} rx={2.5} />
      <path d="M7 8v3M11 8v4.5M15 8v3M19 8v4.5" strokeWidth={1.4} />
    </Svg>
  ),
};

export function ToolIcon({ tool }: { tool: DrawTool }) {
  return <>{DRAW_ICONS[tool]()}</>;
}

export function CursorIcon() {
  return (
    <Svg>
      <path d="M6.5 4.5l12 6.2-5.3 1.6-2.4 5.2z" fill="currentColor" fillOpacity={0.14} />
    </Svg>
  );
}

export function MagnetIcon({ mode }: { mode: "off" | "weak" | "strong" }) {
  return (
    <Svg>
      <path d="M6 4.5v7a6 6 0 0 0 12 0v-7" />
      <path d="M6 8h3.5M14.5 8H18" />
      <path d="M9.5 4.5v7a2.5 2.5 0 0 0 5 0v-7" />
      {mode === "strong" && <path d="M3 3l1.5 1.5M21 3l-1.5 1.5" strokeWidth={1.5} />}
    </Svg>
  );
}

export function LockIcon({ locked }: { locked: boolean }) {
  return (
    <Svg>
      <rect x={5} y={10.5} width={14} height={10} rx={3} />
      <path d={locked ? "M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" : "M8.5 10.5V7a3.5 3.5 0 0 1 6.8-1.2"} />
    </Svg>
  );
}

export function UndoIcon({ redo = false }: { redo?: boolean }) {
  return (
    <Svg>
      <g transform={redo ? "translate(24 0) scale(-1 1)" : undefined}>
        <path d="M9 14L4.5 9.5 9 5" />
        <path d="M4.5 9.5H15a4.5 4.5 0 0 1 0 9h-3" />
      </g>
    </Svg>
  );
}

export function TrashIcon() {
  return (
    <Svg>
      <path d="M4.5 6.5h15" />
      <path d="M9.5 6.5V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v1.5" />
      <path d="M6.5 6.5l.8 12a2 2 0 0 0 2 1.9h5.4a2 2 0 0 0 2-1.9l.8-12" />
      <path d="M10.2 10.5v6M13.8 10.5v6" />
    </Svg>
  );
}
