"use client";

import { use, useMemo } from "react";
import { browser } from "react-dom";
import type { Session } from "@/lib/backtest/session";
import { DEFAULT_THEME, themeVars, upgradeTheme, usePersistentState, type Theme } from "@/lib/settings";
import { useAccountSync } from "@/lib/sync";
import { Dashboard } from "./Dashboard";
import { SessionView } from "./SessionView";

const defaultTheme = () => DEFAULT_THEME;
const noSessions = (): Session[] => [];
const noneOpen = (): string | null => null;

/** Sessions list on the main screen; one session open at a time. */
export function App() {
  // Sessions live in localStorage and the replay reads the clock: render in the browser only.
  use(browser("Backtest sessions are stored in this browser."));
  const syncStatus = useAccountSync();
  const [theme, setTheme] = usePersistentState<Theme>("tos.theme.v1", defaultTheme);
  const [sessions, setSessions] = usePersistentState("tos.sessions.v1", noSessions);
  const [openId, setOpenId] = usePersistentState("tos.openSession.v1", noneOpen);
  const fullTheme = useMemo(() => upgradeTheme(theme), [theme]);
  const open = sessions.find((s) => s.id === openId) ?? null;

  const save = (s: Session) => setSessions((all) => all.map((x) => (x.id === s.id ? s : x)));

  return (
    <div style={themeVars(fullTheme)}>
      {open ? (
        <SessionView
          key={open.id}
          session={open}
          onSave={save}
          onExit={() => setOpenId(null)}
          theme={fullTheme}
          onTheme={setTheme}
          syncStatus={syncStatus}
        />
      ) : (
        <Dashboard
          sessions={sessions}
          syncStatus={syncStatus}
          timeZone={fullTheme.timeZone}
          onCreate={(s) => {
            setSessions((all) => [...all, s]);
            setOpenId(s.id);
          }}
          onOpen={setOpenId}
          onDelete={(id) => setSessions((all) => all.filter((s) => s.id !== id))}
        />
      )}
    </div>
  );
}
