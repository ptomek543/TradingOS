"use client";

import { useState } from "react";
import { CONDITIONS, describeAlert, type Alert, type AlertCondition, type AlertEvent } from "@/lib/alerts";
import { toolInfo, type Drawing } from "@/lib/drawings";
import { Button, Modal, NumberInput, Select } from "@/components/ui/controls";
import { formatDateTime } from "@/lib/time";
import { formatPrice } from "./Watchlist";

/** Right sidebar tab: every alert, on/off, edit, delete, and what fired this session. */
export function AlertsPanel({
  alerts,
  log,
  drawingsBySymbol,
  onCreate,
  onEdit,
  onToggle,
  onDelete,
  onSelectSymbol,
  onClearLog,
  timeZone,
}: {
  alerts: Alert[];
  log: AlertEvent[];
  drawingsBySymbol: Record<string, Drawing[]>;
  onCreate: () => void;
  onEdit: (a: Alert) => void;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
  onSelectSymbol: (s: string) => void;
  onClearLog: () => void;
  timeZone: string;
}) {
  const [tab, setTab] = useState<"alerts" | "log">("alerts");
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-2">
        <span className="text-sm font-semibold">Alerts</span>
        <button
          title="Create alert (Alt+A)"
          onClick={onCreate}
          className="flex h-6 w-6 items-center justify-center rounded text-base text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)]"
        >
          +
        </button>
      </div>
      <div className="flex gap-4 border-b border-[var(--border)] px-3 text-xs">
        {(["alerts", "log"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`-mb-px border-b-2 py-1.5 ${
              tab === t ? "border-[var(--text)]" : "border-transparent text-[var(--muted)] hover:text-[var(--text)]"
            }`}
          >
            {t === "alerts" ? `Alerts (${alerts.length})` : `Log (${log.length})`}
          </button>
        ))}
      </div>

      {tab === "alerts" ? (
        <ul className="flex-1 overflow-y-auto">
          {!alerts.length && (
            <li className="px-3 py-4 text-sm text-[var(--muted)]">
              No alerts. Use + or Alt+A, or select a line on the chart and press Alert.
            </li>
          )}
          {alerts.map((a) => (
            <li key={a.id} className="group border-b border-[var(--border)] px-3 py-2 text-sm hover:bg-[var(--hover)]">
              <div className="flex items-start gap-2">
                <button
                  title={a.active ? "Active: click to stop" : "Stopped: click to restart"}
                  onClick={() => onToggle(a.id)}
                  className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${a.active ? "bg-[var(--up)]" : "bg-[var(--muted)]"}`}
                />
                <button onClick={() => onSelectSymbol(a.symbol)} className="min-w-0 flex-1 text-left">
                  <div className="truncate">{describeAlert(a, drawingsBySymbol[a.symbol], formatPrice)}</div>
                  <div className="truncate text-xs text-[var(--muted)]">
                    {a.message || "No message"} · {a.frequency === "once" ? "Once" : "Every time"}
                    {a.triggeredAt ? ` · fired ${formatDateTime(a.triggeredAt, timeZone)}` : ""}
                  </div>
                </button>
                <span className="flex shrink-0 gap-1 opacity-0 group-hover:opacity-100">
                  <button title="Edit" onClick={() => onEdit(a)} className="text-[var(--muted)] hover:text-[var(--text)]">
                    ✎
                  </button>
                  <button title="Delete" onClick={() => onDelete(a.id)} className="text-[var(--muted)] hover:text-[var(--text)]">
                    ✕
                  </button>
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <ul className="flex-1 overflow-y-auto">
            {!log.length && <li className="px-3 py-4 text-sm text-[var(--muted)]">Nothing has fired yet.</li>}
            {log.map((e) => (
              <li key={e.id} className="border-b border-[var(--border)] px-3 py-2 text-sm">
                <div>{e.text}</div>
                <div className="text-xs text-[var(--muted)]">
                  {formatDateTime(e.at, timeZone, false)} · price {formatPrice(e.price)}
                </div>
              </li>
            ))}
          </ul>
          {log.length > 0 && (
            <button onClick={onClearLog} className="border-t border-[var(--border)] py-1.5 text-xs text-[var(--muted)] hover:text-[var(--text)]">
              Clear log
            </button>
          )}
        </>
      )}
      <p className="border-t border-[var(--border)] px-3 py-2 text-[11px] text-[var(--muted)]">
        Alerts are checked while TradingOS is open in a tab. Futures prices are about 10 minutes delayed.
      </p>
    </div>
  );
}

/** Create or edit an alert, like TradingView's alert dialog. */
export function AlertDialog({
  initial,
  drawings,
  onSave,
  onClose,
}: {
  initial: Alert;
  /** Drawings on the alert's symbol, to name the line it follows. */
  drawings: Drawing[];
  onSave: (a: Alert) => void;
  onClose: () => void;
}) {
  const [a, setA] = useState(initial);
  const target = a.target;
  const line = target.kind === "drawing" ? drawings.find((d) => d.id === target.drawingId) : undefined;
  const isNew = !initial.createdAt;

  return (
    <Modal
      title={isNew ? `Create alert on ${a.symbol}` : `Edit alert on ${a.symbol}`}
      onClose={onClose}
      footer={
        <>
          <span className="flex-1" />
          <Button onClick={onClose}>Cancel</Button>
          <Button
            primary
            onClick={() => {
              onSave({ ...a, active: true, createdAt: a.createdAt || Date.now() });
              onClose();
            }}
          >
            {isNew ? "Create" : "Save"}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-[110px_1fr] items-center gap-x-3 gap-y-3 text-sm">
        <span className="text-[var(--muted)]">Condition</span>
        <div className="flex items-center gap-2">
          <span>{a.symbol}</span>
          <Select<AlertCondition>
            value={a.condition}
            options={CONDITIONS}
            onChange={(condition) => setA({ ...a, condition })}
          />
        </div>

        <span className="text-[var(--muted)]">{target.kind === "price" ? "Price" : "Line"}</span>
        {target.kind === "price" ? (
          <NumberInput
            value={target.price}
            step={target.price >= 100 ? 0.25 : 0.0001}
            onChange={(price) => setA({ ...a, target: { kind: "price", price } })}
          />
        ) : (
          <span>{line ? `${toolInfo(line.tool).label} (follows the line as you move it)` : "Deleted drawing"}</span>
        )}

        <span className="text-[var(--muted)]">Trigger</span>
        <Select<"once" | "every">
          value={a.frequency}
          options={[
            { value: "once", label: "Only once" },
            { value: "every", label: "Every time (at most once a minute)" },
          ]}
          onChange={(frequency) => setA({ ...a, frequency })}
        />

        <span className="self-start pt-1 text-[var(--muted)]">Message</span>
        <textarea
          value={a.message}
          onChange={(e) => setA({ ...a, message: e.target.value })}
          rows={3}
          placeholder="Optional"
          className="resize-none rounded bg-[var(--hover)] px-2 py-1 outline-none ring-[var(--accent)] focus:ring-1"
        />
      </div>
      <p className="mt-4 text-xs text-[var(--muted)]">
        You&apos;ll get a sound and a pop-up, plus a desktop notification if your browser allows it.
      </p>
    </Modal>
  );
}

/** Pop-ups for fired alerts, bottom right, until closed. */
export function AlertToasts({
  events,
  onDismiss,
  timeZone,
}: {
  events: AlertEvent[];
  onDismiss: (id: string) => void;
  timeZone: string;
}) {
  if (!events.length) return null;
  return (
    <div className="fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2">
      {events.slice(-5).map((e) => (
        <div key={e.id} className="rounded-md border border-[#f7a600] bg-[var(--panel)] p-3 text-sm shadow-2xl">
          <div className="flex items-start gap-2">
            <span className="text-lg leading-none">⏰</span>
            <div className="min-w-0 flex-1">
              <div className="font-semibold">Alert on {e.symbol}</div>
              <div className="break-words">{e.text}</div>
              <div className="mt-1 text-xs text-[var(--muted)]">
                {formatDateTime(e.at, timeZone, false)} · price {formatPrice(e.price)}
              </div>
            </div>
            <button onClick={() => onDismiss(e.id)} className="text-[var(--muted)] hover:text-[var(--text)]" title="Close">
              ✕
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
