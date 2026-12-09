// The app frame's ties to its host: the menu bar, files dropped on the window or handed
// over by the system, the window's title, whether closing must ask first (an analysis is
// running), and the session the desktop app reopens.

import { useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useHealth, useJobs } from "@/api/hooks";
import { useApp } from "@/app/store";
import { openSettings } from "@/app/SettingsSheet";
import { resultsHref, sortJobs } from "@/features/jobs/jobModel";
import { readRecent, withRecent } from "@/features/jobs/paletteModel";
import { topRuns, useRunLabel } from "@/features/jobs/runLabel";
import { recentCards } from "@/features/library/recentModel";
import { safeLocalStorage } from "../storage";
import { appMenu, pressShortcut, RECENT_SHOWN, runCommand } from "./appMenu";
import { host } from "./index";
import { useMenuState } from "./menuState";
import { useOpenPaths, usePickers } from "./openPaths";
import { useSession } from "./session";

/** `name — FluoroStats`, or the app's name alone. */
export const windowTitle = (name: string) => (name ? `${name} — FluoroStats` : "FluoroStats");

/** Open Recent's datasets, runs and stacks, newest first. */
function useRecent() {
  const stackPath = useApp((st) => st.stackPath);
  const jobs = useJobs().data;
  const label = useRunLabel();
  // read again whenever a stack opens (the palette keeps the list; the open one is first)
  const stacks = useMemo(() => {
    const kept = readRecent(safeLocalStorage());
    return stackPath ? withRecent(kept, stackPath) : kept;
  }, [stackPath]);
  return useMemo(() => {
    const all = jobs ?? [];
    const datasets = recentCards(stacks, all).map((c) => ({ path: c.path, label: c.context ? `${c.name} — ${c.context}` : c.name }));
    const runs = topRuns(sortJobs(all))
      .slice(0, RECENT_SHOWN)
      .map((j) => ({ id: j.id, title: label(j).title }));
    return { datasets, runs, stacks };
  }, [stacks, jobs, label]);
}

export function useHostShell(documentName: string): void {
  const navigate = useNavigate();
  const openPaths = useOpenPaths();
  const { pickFolder, pickStack } = usePickers();
  const folderPath = useApp((st) => st.folderPath);
  const recent = useRecent();
  const running = (useJobs().data ?? []).some((j) => j.status === "running" || j.status === "queued");
  const { runBlocked, canSave } = useMenuState();
  const helpUrl = useHealth().data?.help ?? "";
  useSession();

  const menu = useMemo(
    () =>
      appMenu({
        go: (to) => navigate(to),
        pickFolder: () => void pickFolder(),
        pickStack: () => void pickStack(),
        showLibrary: () => navigate("/", { state: { library: folderPath } }),
        run: () => runCommand(navigate),
        runBlocked,
        canSave,
        press: (id) => pressShortcut(id),
        settings: openSettings,
        help: () => void (helpUrl && host.openExternal(helpUrl)),
        recent,
        open: (path) => void openPaths([path]),
        openRun: (id) => navigate(resultsHref(id)),
      }),
    [navigate, pickFolder, pickStack, folderPath, recent, openPaths, runBlocked, canSave, helpUrl],
  );

  useEffect(() => {
    void host.setMenu(menu);
  }, [menu]);
  useEffect(() => host.onDrop((paths) => void openPaths(paths)), [openPaths]);
  useEffect(() => host.onOpened((paths) => void openPaths(paths)), [openPaths]);
  useEffect(() => host.setTitle(windowTitle(documentName)), [documentName]);
  useEffect(() => host.setBusy(running), [running]);
}
