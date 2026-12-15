"use client";

import { useEffect, useRef } from "react";
import { linePriceAt, toolInfo, type Drawing } from "./drawings";
import { subscribeTickers } from "./market/binance";
import { getFuturesQuotes, isFutures } from "./market/futures";

export type AlertCondition = "crossing" | "crossing_up" | "crossing_down";

export type Alert = {
  id: string;
  symbol: string;
  condition: AlertCondition;
  /** A fixed price, or a line drawing whose price is followed over time. */
  target: { kind: "price"; price: number } | { kind: "drawing"; drawingId: string };
  message: string;
  /** "once" turns the alert off after it fires; "every" fires at most once a minute. */
  frequency: "once" | "every";
  active: boolean;
  createdAt: number;
  triggeredAt?: number;
};

/** A fired alert, for the pop-up and the log. */
export type AlertEvent = { id: string; alertId: string; symbol: string; text: string; price: number; at: number };

export const CONDITIONS: { value: AlertCondition; label: string }[] = [
  { value: "crossing", label: "Crossing" },
  { value: "crossing_up", label: "Crossing Up" },
  { value: "crossing_down", label: "Crossing Down" },
];

const FUTURES_POLL_MS = 5000;
const EVERY_MIN_GAP_MS = 60_000;

export const newAlertId = () => Math.random().toString(36).slice(2, 10);

export function describeAlert(a: Alert, drawings: Drawing[] | undefined, fmt: (n: number) => string) {
  const cond = CONDITIONS.find((c) => c.value === a.condition)?.label ?? a.condition;
  if (a.target.kind === "price") return `${a.symbol} ${cond} ${fmt(a.target.price)}`;
  const id = a.target.drawingId;
  const d = drawings?.find((x) => x.id === id);
  return `${a.symbol} ${cond} ${d ? toolInfo(d.tool).label.toLowerCase() : "deleted drawing"}`;
}

/** The price an alert compares against right now, or null if it can't fire. */
function levelOf(a: Alert, drawings: Drawing[] | undefined, nowSec: number): number | null {
  if (a.target.kind === "price") return a.target.price;
  const id = a.target.drawingId;
  const d = drawings?.find((x) => x.id === id);
  return d ? linePriceAt(d, nowSec) : null;
}

function crossed(cond: AlertCondition, prev: number, cur: number, level: number) {
  const up = prev < level && cur >= level;
  const down = prev > level && cur <= level;
  return cond === "crossing_up" ? up : cond === "crossing_down" ? down : up || down;
}

/**
 * Watches prices for every symbol with an active alert (not just the one on
 * screen) and calls `onFire` when one crosses. Crypto streams live; futures
 * are polled and, like their charts, about 10 minutes delayed. Runs only while
 * the app is open.
 */
export function useAlertEngine(
  alerts: Alert[],
  drawingsBySymbol: Record<string, Drawing[]>,
  onFire: (alert: Alert, price: number) => void,
) {
  const state = useRef({ alerts, drawingsBySymbol, onFire });
  const lastPrice = useRef(new Map<string, number>());
  const lastFired = useRef(new Map<string, number>());

  useEffect(() => {
    state.current = { alerts, drawingsBySymbol, onFire };
  });

  const symbols = [...new Set(alerts.filter((a) => a.active).map((a) => a.symbol))].sort().join(",");

  useEffect(() => {
    if (!symbols) return;
    const list = symbols.split(",");

    const check = (symbol: string, price: number) => {
      const prev = lastPrice.current.get(symbol);
      lastPrice.current.set(symbol, price);
      if (prev === undefined || prev === price) return;
      const { alerts, drawingsBySymbol, onFire } = state.current;
      const now = Date.now();
      for (const a of alerts) {
        if (!a.active || a.symbol !== symbol) continue;
        const level = levelOf(a, drawingsBySymbol[symbol], Math.floor(now / 1000));
        if (level === null || !crossed(a.condition, prev, price, level)) continue;
        // Also guards "once" alerts until the app has switched them off.
        if (now - (lastFired.current.get(a.id) ?? 0) < EVERY_MIN_GAP_MS) continue;
        lastFired.current.set(a.id, now);
        onFire(a, price);
      }
    };

    const crypto = list.filter((s) => !isFutures(s));
    const futures = list.filter(isFutures);
    const stopCrypto = subscribeTickers(crypto, (t) => check(t.symbol, t.lastPrice));

    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const poll = async () => {
      try {
        for (const q of await getFuturesQuotes(futures)) if (!stopped) check(q.symbol, q.lastPrice);
      } catch {
        // Try again next round.
      }
      if (!stopped) timer = setTimeout(poll, FUTURES_POLL_MS);
    };
    if (futures.length) void poll();

    return () => {
      stopped = true;
      clearTimeout(timer);
      stopCrypto();
    };
  }, [symbols]);
}

// ---------------------------------------------------------------------------
// Sound and desktop notification
// ---------------------------------------------------------------------------
let audio: AudioContext | null = null;

/** Three short beeps. */
export function playAlertSound() {
  try {
    audio ??= new AudioContext();
    const ctx = audio;
    [0, 0.18, 0.36].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + offset);
      gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + offset + 0.14);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + offset);
      osc.stop(ctx.currentTime + offset + 0.15);
    });
  } catch {
    // No audio available.
  }
}

export function showDesktopNotification(title: string, body: string) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    new Notification(title, { body, tag: title });
  } catch {
    // Some browsers only allow notifications from a service worker.
  }
}

/** Asks once (the browser shows its own prompt); later calls do nothing. */
export function requestNotificationPermission() {
  if (typeof Notification !== "undefined" && Notification.permission === "default") {
    void Notification.requestPermission();
  }
}
