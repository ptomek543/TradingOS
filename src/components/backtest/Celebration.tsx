"use client";

import { useEffect, useRef, useState } from "react";
import type { Ledger } from "@/lib/backtest/engine";
import { money } from "@/lib/format";

const COLORS = ["#30d158", "#64d2ff", "#ffd60a", "#ff9f0a", "#bf5af2", "#ffffff"];

/** A passed evaluation: confetti, the numbers, then on to the funded account. */
export function Celebration({
  ledger: l,
  title,
  startBalance,
  onFunded,
  onClose,
}: {
  ledger: Ledger;
  title: string;
  startBalance: number;
  onFunded: () => void;
  onClose: () => void;
}) {
  const [leaving, setLeaving] = useState(false);
  const profit = l.balance - startBalance;
  const wins = l.closed.filter((t) => (t.pnl ?? 0) > 0).length;

  const goFunded = () => {
    setLeaving(true);
    setTimeout(onFunded, 450);
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-md transition-opacity duration-500 ${
        leaving ? "opacity-0" : "fade-in"
      }`}
    >
      <Confetti />
      <div
        className={`celebrate-in relative w-[440px] rounded-[28px] border border-[var(--border)] bg-[var(--panel)] p-8 text-center shadow-[0_40px_120px_rgba(0,0,0,0.7)] transition-transform duration-500 ${
          leaving ? "scale-95" : ""
        }`}
      >
        <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-[#30d15822] text-[#30d158] shadow-[0_0_0_10px_#30d1580d]">
          <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path className="check-draw" d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </div>
        <div className="mt-5 text-xs font-bold uppercase tracking-[0.18em] text-[#30d158]">Evaluation passed</div>
        <h2 className="mt-1.5 text-[28px] font-extrabold tracking-tight">Congratulations!</h2>
        <p className="mt-1.5 text-sm text-[var(--muted)]">{title.replace(" · Evaluation", "")} is ready to be funded.</p>

        <div className="mt-6 grid grid-cols-3 gap-2">
          <Stat label="Profit" value={money(profit, true)} color="#30d158" />
          <Stat label="Trades" value={String(l.closed.length)} />
          <Stat label="Won" value={l.closed.length ? `${Math.round((wins / l.closed.length) * 100)}%` : "—"} />
        </div>

        <button onClick={goFunded} className="btn-primary mt-7 h-11 w-full text-[15px]">
          Continue as a funded account
        </button>
        <p className="mt-2.5 text-[11px] text-[var(--muted)]">Same date and charts, a fresh funded balance with the funded rules.</p>
        <button onClick={onClose} className="mt-3 text-xs font-semibold text-[var(--muted)] transition-colors hover:text-[var(--text)]">
          Not now
        </button>
      </div>
    </div>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="rounded-2xl bg-[var(--bg)] px-3 py-3">
      <div className="text-[11px] font-semibold text-[var(--muted)]">{label}</div>
      <div className="mt-0.5 text-lg font-bold tabular-nums" style={{ color }}>
        {value}
      </div>
    </div>
  );
}

/** Two bursts of confetti from the bottom corners that drift down and fade. */
function Confetti() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const dpr = window.devicePixelRatio || 1;
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.scale(dpr, dpr);

    type P = { x: number; y: number; vx: number; vy: number; r: number; vr: number; size: number; color: string; round: boolean };
    const parts: P[] = [];
    const burst = (x: number, dir: number) => {
      for (let i = 0; i < 90; i++) {
        const angle = -Math.PI / 2 + dir * (0.15 + Math.random() * 0.55);
        const speed = 11 + Math.random() * 10;
        parts.push({
          x,
          y: h + 10,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          r: Math.random() * Math.PI,
          vr: (Math.random() - 0.5) * 0.35,
          size: 5 + Math.random() * 6,
          color: COLORS[Math.floor(Math.random() * COLORS.length)],
          round: Math.random() < 0.3,
        });
      }
    };
    burst(w * 0.08, 1);
    burst(w * 0.92, -1);
    const second = setTimeout(() => {
      burst(w * 0.25, 0.4);
      burst(w * 0.75, -0.4);
    }, 450);

    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const age = (now - start) / 1000;
      ctx.clearRect(0, 0, w, h);
      ctx.globalAlpha = Math.max(0, Math.min(1, 4.5 - age));
      for (const p of parts) {
        p.vy += 0.32;
        p.vx *= 0.985;
        p.vy *= 0.985;
        p.x += p.vx + Math.sin(now / 300 + p.size) * 0.6;
        p.y += p.vy;
        p.r += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.fillStyle = p.color;
        if (p.round) {
          ctx.beginPath();
          ctx.arc(0, 0, p.size / 2.4, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        }
        ctx.restore();
      }
      if (age < 4.5) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      clearTimeout(second);
      cancelAnimationFrame(frame);
    };
  }, []);
  return <canvas ref={ref} className="pointer-events-none fixed inset-0 h-full w-full" />;
}
