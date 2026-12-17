import type { ReactNode } from "react";
import type { DrawTool } from "@/lib/drawings";

/*
 * Toolbar icon set. Lines are drawn in the current text color; the small
 * rings are the points you click to place the tool (they light up on hover
 * and fill in when the tool is active). Animations live in globals.css under
 * `.tool-btn`.
 */

const UP = "#30d158";
const DOWN = "#ff453a";

function Svg({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={22}
      height={22}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`tool-svg ${className}`}
      aria-hidden
    >
      {children}
    </svg>
  );
}

/** A click point. */
const Node = ({ x, y }: { x: number; y: number }) => <circle className="tool-node" cx={x} cy={y} r={2.1} />;

/** A line that fades out, for rays that run off to the edge of the chart. */
function Fade({ id, x1, y1, x2, y2 }: { id: string; x1: number; y1: number; x2: number; y2: number }) {
  return (
    <>
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={x1} y1={y1} x2={x2} y2={y2}>
          <stop offset="0" stopColor="currentColor" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={`url(#${id})`} />
    </>
  );
}

const DRAW_ICONS: Record<DrawTool, () => ReactNode> = {
  trendline: () => (
    <Svg>
      <line x1={5.5} y1={18.5} x2={18.5} y2={5.5} />
      <Node x={5.5} y={18.5} />
      <Node x={18.5} y={5.5} />
    </Svg>
  ),
  ray: () => (
    <Svg>
      <line x1={4.5} y1={19.5} x2={12} y2={12} />
      <Fade id="ti-ray" x1={12} y1={12} x2={21.5} y2={2.5} />
      <Node x={4.5} y={19.5} />
      <Node x={12} y={12} />
    </Svg>
  ),
  hray: () => (
    <Svg>
      <Fade id="ti-hray" x1={5} y1={12} x2={22} y2={12} />
      <path d="M14 9l3 3-3 3" opacity={0.55} />
      <Node x={5} y={12} />
    </Svg>
  ),
  hline: () => (
    <Svg>
      <line x1={2} y1={12} x2={22} y2={12} />
      <path d="M2 7h20M2 17h20" strokeDasharray="1.5 3" opacity={0.3} />
      <Node x={12} y={12} />
    </Svg>
  ),
  vline: () => (
    <Svg>
      <line x1={12} y1={2} x2={12} y2={22} />
      <path d="M7 2v20M17 2v20" strokeDasharray="1.5 3" opacity={0.3} />
      <Node x={12} y={12} />
    </Svg>
  ),
  arrow: () => (
    <Svg>
      <line x1={5} y1={19} x2={18} y2={6} />
      <path d="M10.5 5.5H18.5V13.5" strokeWidth={1.9} />
      <Node x={5} y={19} />
    </Svg>
  ),
  channel: () => (
    <Svg>
      <path d="M3.5 15.5L15.5 3.5L20.5 8.5L8.5 20.5Z" fill="currentColor" fillOpacity={0.12} stroke="none" />
      <line x1={3.5} y1={15.5} x2={15.5} y2={3.5} />
      <line x1={8.5} y1={20.5} x2={20.5} y2={8.5} />
      <line x1={6} y1={18} x2={18} y2={6} strokeDasharray="1.5 2.5" opacity={0.5} />
      <Node x={3.5} y={15.5} />
      <Node x={15.5} y={3.5} />
      <Node x={20.5} y={8.5} />
    </Svg>
  ),
  fib: () => (
    <Svg>
      <line x1={3} y1={4.5} x2={21} y2={4.5} />
      <line x1={3} y1={9} x2={21} y2={9} opacity={0.75} />
      <line x1={3} y1={12.5} x2={21} y2={12.5} opacity={0.55} />
      <line x1={3} y1={15.5} x2={21} y2={15.5} opacity={0.75} />
      <line x1={3} y1={19.5} x2={21} y2={19.5} />
      <path d="M3 9h18v6.5H3z" fill="currentColor" fillOpacity={0.1} stroke="none" />
      <line x1={6} y1={19.5} x2={18} y2={4.5} strokeDasharray="2 2" opacity={0.6} />
      <Node x={6} y={19.5} />
      <Node x={18} y={4.5} />
    </Svg>
  ),
  rect: () => (
    <Svg>
      <rect x={4.5} y={6} width={15} height={12} rx={1} fill="currentColor" fillOpacity={0.12} />
      <Node x={4.5} y={18} />
      <Node x={19.5} y={6} />
    </Svg>
  ),
  text: () => (
    <Svg>
      <path d="M4.5 7.5V5h11v2.5M10 5v14M7.5 19h5" strokeWidth={1.8} />
      <path className="tool-caret" d="M18.5 10v9" stroke="var(--accent)" strokeWidth={1.6} />
    </Svg>
  ),
  long: () => (
    <Svg>
      <rect x={4} y={3.5} width={16} height={8.5} rx={1} fill={UP} fillOpacity={0.35} stroke={UP} strokeWidth={1.2} />
      <rect x={4} y={12} width={16} height={7} rx={1} fill={DOWN} fillOpacity={0.3} stroke={DOWN} strokeWidth={1.2} />
      <path d="M10 9l2-2.5 2 2.5" stroke={UP} strokeWidth={1.8} />
      <line x1={4} y1={12} x2={20} y2={12} />
      <Node x={4} y={12} />
    </Svg>
  ),
  short: () => (
    <Svg>
      <rect x={4} y={5} width={16} height={7} rx={1} fill={DOWN} fillOpacity={0.3} stroke={DOWN} strokeWidth={1.2} />
      <rect x={4} y={12} width={16} height={8.5} rx={1} fill={UP} fillOpacity={0.35} stroke={UP} strokeWidth={1.2} />
      <path d="M10 15l2 2.5 2-2.5" stroke={UP} strokeWidth={1.8} />
      <line x1={4} y1={12} x2={20} y2={12} />
      <Node x={4} y={12} />
    </Svg>
  ),
  measure: () => (
    <Svg>
      <path d="M3.5 17.5L17.5 3.5L20.5 6.5L6.5 20.5Z" fill="currentColor" fillOpacity={0.1} />
      <path d="M7 14l1.6 1.6M9.5 11.5l2.4 2.4M12 9l1.6 1.6M14.5 6.5l2.4 2.4" strokeWidth={1.3} />
    </Svg>
  ),
};

export function ToolIcon({ tool }: { tool: DrawTool }) {
  return <>{DRAW_ICONS[tool]()}</>;
}

export function CursorIcon() {
  return (
    <Svg>
      <path d="M12 3v3.5M12 17.5V21M3 12h3.5M17.5 12H21" opacity={0.45} />
      <path d="M9 8.5v9.5l2.6-2.4 1.8 3.9 1.9-.9-1.8-3.8h3.6Z" fill="currentColor" fillOpacity={0.18} strokeWidth={1.4} />
    </Svg>
  );
}

export function MagnetIcon({ mode }: { mode: "off" | "weak" | "strong" }) {
  return (
    <Svg className={mode === "off" ? "" : "tool-magnet-on"}>
      {mode !== "off" && (
        <g className="tool-field" stroke="var(--accent)" strokeWidth={1.2}>
          <path d="M4 3.5c-1 1-1 2.5 0 3.5" />
          <path d="M20 3.5c1 1 1 2.5 0 3.5" />
          {mode === "strong" && <path d="M2 2c-2 2.3-2 5.7 0 8M22 2c2 2.3 2 5.7 0 8" opacity={0.6} />}
        </g>
      )}
      <path d="M7 3.5v8a5 5 0 0 0 10 0v-8" strokeWidth={3.2} strokeLinecap="butt" />
      <path d="M7 3.5v3" stroke={DOWN} strokeWidth={3.4} strokeLinecap="butt" />
      <path d="M17 3.5v3" stroke="#b2b5be" strokeWidth={3.4} strokeLinecap="butt" />
    </Svg>
  );
}

export function LockIcon({ locked }: { locked: boolean }) {
  return (
    <Svg>
      <path
        className="tool-shackle"
        d={locked ? "M8.5 11V8a3.5 3.5 0 0 1 7 0v3" : "M8.5 11V6.5a3.5 3.5 0 0 1 7 0V7"}
      />
      <rect x={5.5} y={11} width={13} height={9.5} rx={2.2} fill="currentColor" fillOpacity={0.14} />
      <circle cx={12} cy={15.2} r={1.3} fill={locked ? "var(--accent)" : "currentColor"} stroke="none" />
      <line x1={12} y1={16.2} x2={12} y2={18} strokeWidth={1.4} />
    </Svg>
  );
}

export function UndoIcon({ redo = false }: { redo?: boolean }) {
  return (
    <Svg className={redo ? "-scale-x-100" : ""}>
      <path d="M9 5L4.5 9.5 9 14" />
      <path d="M4.5 9.5h9.5a5.5 5.5 0 0 1 0 11h-3" />
    </Svg>
  );
}

export function TrashIcon() {
  return (
    <Svg>
      <g className="tool-lid">
        <path d="M4 6.5h16" />
        <path d="M9.5 6.5V4.5h5v2" />
      </g>
      <path d="M6 6.5l1 13a1.5 1.5 0 0 0 1.5 1.4h7a1.5 1.5 0 0 0 1.5-1.4l1-13" fill="currentColor" fillOpacity={0.12} />
      <path d="M10 10.5v6.5M14 10.5v6.5" strokeWidth={1.4} />
    </Svg>
  );
}
