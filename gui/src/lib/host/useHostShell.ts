// The app frame's ties to its host: the menu bar, files dropped on the window, the
// window's title, whether closing must ask first (an analysis is running), and the
// session the desktop app reopens.

import { useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useJobs } from "@/api/hooks";
import { useApp } from "@/app/store";
import { readRecent, withRecent } from "@/features/jobs/paletteModel";
import { safeLocalStorage } from "../storage";
import { appMenu, pressShortcut, runCommand } from "./appMenu";
import { host } from "./index";
import { useOpenPaths, usePickers } from "./openPaths";
import { useSession } from "./session";

/** `name — FluoroStats`, or the app's name alone. */
export const windowTitle = (name: string) => (name ? `${name} — FluoroStats` : "FluoroStats");

export function useHostShell(documentName: string): void {
  const navigate = useNavigate();
  const openPaths = useOpenPaths();
  const { pickFolder, pickStack } = usePickers();
  const folderPath = useApp((st) => st.folderPath);
  const stackPath = useApp((st) => st.stackPath);
  // read again whenever a stack opens (the palette keeps the list; the open one is first)
  const recent = useMemo(() => {
    const kept = readRecent(safeLocalStorage());
    return stackPath ? withRecent(kept, stackPath) : kept;
  }, [stackPath]);
  const running = (useJobs().data ?? []).some((j) => j.status === "running" || j.status === "queued");
  useSession();

  const menu = useMemo(
    () =>
      appMenu({
        go: (to) => navigate(to),
        pickFolder: () => void pickFolder(),
        pickStack: () => void pickStack(),
        showLibrary: () => navigate("/", { state: { library: folderPath } }),
        run: () => runCommand(navigate),
        press: (id) => pressShortcut(id),
        recent,
        open: (path) => void openPaths([path]),
      }),
    [navigate, pickFolder, pickStack, folderPath, recent, openPaths],
  );

  useEffect(() => {
    void host.setMenu(menu);
  }, [menu]);
  useEffect(() => host.onDrop((paths) => void openPaths(paths)), [openPaths]);
  useEffect(() => host.setTitle(windowTitle(documentName)), [documentName]);
  useEffect(() => host.setBusy(running), [running]);
}
