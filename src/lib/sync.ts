"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import type { Json } from "@/lib/supabase/database.types";
import { onLocalWrite, storeRaw } from "./settings";

export type SyncStatus =
  | { state: "off" } // Supabase not configured
  | { state: "local" } // signed out: saved in this browser only
  | { state: "loading" }
  | { state: "saving" }
  | { state: "saved" }
  | { state: "error"; message: string };

/** Every app setting lives under this localStorage prefix, and all of it syncs. */
const PREFIX = "tos.";
const DEBOUNCE_MS = 800;

function localKeys() {
  const out: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(PREFIX)) out.push(k);
  }
  return out;
}

/**
 * Mirrors the app's saved settings (theme, indicators, watchlist, drawings,
 * layouts, alerts...) to the signed-in user's account.
 *
 * - On sign-in the account wins: its values replace this browser's. Anything
 *   the account doesn't have yet (e.g. a first sign-in) is uploaded.
 * - After that, each change is saved a moment after it's made.
 * - Coming back to the tab pulls changes made on other devices.
 */
export function useAccountSync(): SyncStatus {
  const [status, setStatus] = useState<SyncStatus>(isSupabaseConfigured ? { state: "loading" } : { state: "off" });

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const supabase = createClient();
    let userId: string | null | undefined;
    let pullGen = 0;
    let inflight = 0;
    const pending = new Map<string, string>();
    const timers = new Map<string, ReturnType<typeof setTimeout>>();

    const settle = () => {
      if (!inflight && !pending.size) setStatus({ state: "saved" });
    };

    const save = async (key: string) => {
      clearTimeout(timers.get(key));
      timers.delete(key);
      const raw = pending.get(key);
      pending.delete(key);
      if (!userId || raw === undefined) return;
      inflight++;
      const { error } = await supabase
        .from("user_settings")
        .upsert({ user_id: userId, key, value: JSON.parse(raw) as NonNullable<Json> });
      inflight--;
      if (error) setStatus({ state: "error", message: error.message });
      else settle();
    };

    const queue = (key: string, raw: string) => {
      if (!userId || !key.startsWith(PREFIX)) return;
      pending.set(key, raw);
      clearTimeout(timers.get(key));
      timers.set(
        key,
        setTimeout(() => void save(key), DEBOUNCE_MS),
      );
      setStatus({ state: "saving" });
    };

    const pull = async (first: boolean) => {
      const gen = ++pullGen;
      const uid = userId;
      if (!uid) return;
      if (first) setStatus({ state: "loading" });
      const { data, error } = await supabase.from("user_settings").select("key, value");
      if (gen !== pullGen || uid !== userId) return;
      if (error) {
        setStatus({ state: "error", message: error.message });
        return;
      }
      const remote = new Set<string>();
      for (const row of data) {
        remote.add(row.key);
        if (pending.has(row.key)) continue; // a local edit is about to be saved
        const raw = JSON.stringify(row.value);
        if (localStorage.getItem(row.key) !== raw) storeRaw(row.key, raw);
      }
      if (first) {
        for (const k of localKeys()) if (!remote.has(k)) queue(k, localStorage.getItem(k)!);
      }
      settle();
    };

    const setUser = (id: string | null) => {
      if (id === userId) return;
      userId = id;
      timers.forEach(clearTimeout);
      timers.clear();
      pending.clear();
      if (id) void pull(true);
      else setStatus({ state: "local" });
    };

    const stopWrites = onLocalWrite(queue);
    supabase.auth.getUser().then(({ data }) => setUser(data.user?.id ?? null));
    // Supabase advises against calling it from inside this callback: defer.
    const { data: auth } = supabase.auth.onAuthStateChange((_event, session) => {
      setTimeout(() => setUser(session?.user?.id ?? null), 0);
    });

    const onVisible = () => {
      if (document.visibilityState === "visible" && userId) void pull(false);
    };
    const flushAll = () => [...timers.keys()].forEach((k) => void save(k));
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pagehide", flushAll);

    return () => {
      flushAll();
      stopWrites();
      auth.subscription.unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", flushAll);
    };
  }, []);

  return status;
}
