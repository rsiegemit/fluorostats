// The app frame's ties to its host: the menu bar, files dropped on the window or handed
// over by the system, the window's title, whether closing must ask first (an analysis is
// running), and the session the desktop app reopens.

import { useCallback, useEffect, useMemo, useState } from "react";
import { APP_NAME } from "@/lib/appName";
import { useNavigate } from "react-router-dom";
import { useJobs } from "@/api/hooks";
import { useApp } from "@/app/store";
import { openHelp } from "@/app/HelpSheet";
import { openSettings } from "@/app/SettingsSheet";
import { checkForUpdates } from "@/app/UpdateSheet";
import { resultsHref, sortJobs } from "@/features/jobs/jobModel";
import { topRuns, useRunLabel } from "@/features/jobs/runLabel";
import { menuDatasets, recentCards } from "@/features/library/recentModel";
import { safeLocalStorage } from "@/lib/storage";
import { appMenu, pressShortcut, RECENT_SHOWN, runCommand } from "@/lib/host/appMenu";
import { host } from "@/lib/host";
import { useMenuState } from "@/lib/host/menuState";
import { useOpenPaths, usePickers } from "@/lib/host/openPaths";
import { useSession } from "./session";
import { readRecent, RECENT_DATASETS_KEY, withRecent, writeRecent } from "@/lib/recent";

/** `name — <app>`, or the app's name alone; `app`: the running build's name (r13 desktop L4: a development build's). */
export const windowTitle = (name: string, app = APP_NAME) => (name ? `${name} — ${app}` : app);

/** The newest run Open Recent was cleared after (its `created`): older runs are not listed again. */
const CLEARED_KEY = "fluorostats.recentClearedAfter";

/** What Open Recent lists from this machine's storage: the stacks (the open one first), the datasets opened, and the run it was cleared after. */
function readLists(stackPath: string | null) {
  const storage = safeLocalStorage();
  const kept = readRecent(storage);
  return { stacks: stackPath ? withRecent(kept, stackPath) : kept, opened: readRecent(storage, RECENT_DATASETS_KEY), after: Number(storage?.getItem(CLEARED_KEY)) || 0 };
}

/** Open Recent's datasets, runs and stacks, newest first, and Clear Menu. */
function useRecent() {
  const stackPath = useApp((st) => st.stackPath);
  const jobs = useJobs().data;
  const label = useRunLabel();
  // read again whenever a stack opens (the palette keeps the list; the open one is first) and when the menu is cleared
  const [{ stacks, opened, after }, setLists] = useState(() => readLists(stackPath));
  useEffect(() => setLists(readLists(stackPath)), [stackPath]);
  const clear = useCallback(() => {
    const storage = safeLocalStorage();
    writeRecent(storage, []);
    writeRecent(storage, [], RECENT_DATASETS_KEY);
    try {
      storage?.setItem(CLEARED_KEY, String(Math.max(0, ...(jobs ?? []).map((j) => j.created))));
    } catch {
      /* blocked storage: the runs come back on the next launch */
    }
    setLists(readLists(null));
  }, [jobs]);
  const recent = useMemo(() => {
    const all = (jobs ?? []).filter((j) => j.created > after);
    // the datasets opened as such first; then the folders of other stacks and runs, each as the dataset it is part of
    const datasets = menuDatasets(opened, recentCards(stacks, all), jobs ?? []);
    const runs = topRuns(sortJobs(all))
      .slice(0, RECENT_SHOWN)
      .map((j) => ({ id: j.id, title: label(j).title }));
    return { datasets, runs, stacks };
  }, [stacks, opened, after, jobs, label]);
  return { recent, clear };
}

export function useHostShell(documentName: string): void {
  const navigate = useNavigate();
  const openPaths = useOpenPaths();
  const { pickFolder, pickStack } = usePickers();
  const folderPath = useApp((st) => st.folderPath);
  const { recent, clear } = useRecent();
  const running = (useJobs().data ?? []).some((j) => j.status === "running" || j.status === "queued");
  const { runBlocked, hasRunnable, canSave, canExport } = useMenuState();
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
        hasRunnable,
        canSave,
        canExport,
        press: (id) => pressShortcut(id),
        settings: openSettings,
        help: openHelp,
        recent,
        open: (path) => void openPaths([path]),
        openRun: (id) => navigate(resultsHref(id)),
        clearRecent: clear,
        checkUpdates: host.updates ? () => void checkForUpdates(true) : undefined,
      }),
    [navigate, pickFolder, pickStack, folderPath, recent, clear, openPaths, runBlocked, hasRunnable, canSave, canExport],
  );

  useEffect(() => {
    void host.setMenu(menu);
  }, [menu]);
  useEffect(() => host.onDrop((paths) => void openPaths(paths)), [openPaths]);
  useEffect(() => host.onOpened((paths) => void openPaths(paths)), [openPaths]);
  const [app, setApp] = useState(APP_NAME);
  useEffect(() => {
    host.appName().then((name) => name && setApp(name), () => undefined);
  }, []);
  useEffect(() => host.setTitle(windowTitle(documentName, app)), [documentName, app]);
  useEffect(() => host.setBusy(running), [running]);
}
