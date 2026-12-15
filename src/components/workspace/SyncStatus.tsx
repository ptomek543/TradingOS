"use client";

import type { SyncStatus as Status } from "@/lib/sync";

/** Where the user's settings, drawings and layouts are being saved. */
export function SyncStatus({ status }: { status: Status }) {
  const view = {
    off: null,
    local: { icon: "◌", text: "Saved in this browser", title: "Sign in to keep your setup on every device" },
    loading: { icon: "⟳", text: "Loading…", title: "Loading your setup from your account" },
    saving: { icon: "⟳", text: "Saving…", title: "Saving to your account" },
    saved: { icon: "✓", text: "Saved", title: "Everything is saved to your account" },
    error: {
      icon: "!",
      text: "Not saved",
      title: status.state === "error" ? `Couldn't save to your account: ${status.message}` : "",
    },
  }[status.state];
  if (!view) return null;
  return (
    <span
      title={view.title}
      className={`flex items-center gap-1 text-xs ${status.state === "error" ? "text-[var(--down)]" : "text-[var(--muted)]"}`}
    >
      <span className={status.state === "saving" || status.state === "loading" ? "animate-spin" : ""}>{view.icon}</span>
      {view.text}
    </span>
  );
}
