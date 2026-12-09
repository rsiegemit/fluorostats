// The app frame's ties to its host: the menu bar, files dropped on the window, the
// window's title, whether closing must ask first (an analysis is running), and the
// session the desktop app reopens.

import { useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useJobs } from "@/api/hooks";
import { useApp } from "@/app/store";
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
      }),
    [navigate, pickFolder, pickStack, folderPath],
  );

  useEffect(() => {
    void host.setMenu(menu);
  }, [menu]);
  useEffect(() => host.onDrop((paths) => void openPaths(paths)), [openPaths]);
  useEffect(() => host.setTitle(windowTitle(documentName)), [documentName]);
  useEffect(() => host.setBusy(running), [running]);
}
