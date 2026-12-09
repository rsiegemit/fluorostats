import { useEffect, useRef } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import clsx from "clsx";
import { useFiles } from "@/api/hooks";
import { JobsIndicator } from "@/features/jobs/JobsIndicator";
import { CommandPalette } from "@/features/jobs/CommandPalette";
import { openPalette } from "@/features/jobs/usePaletteShortcuts";
import { Announcer, BrandMark, Tooltip } from "@/components";
import { ariaKeys, SHORTCUTS } from "@/lib/shortcuts";
import { Search } from "lucide-react";
import { ICON_LG } from "@/components/icon";
import { basename, dirname } from "@/lib/format";
import { datasetName, fmtDate } from "@/lib/runName";
import { installChromeMenuGuard } from "@/lib/chromeMenu";
import { installFocusRescue, landOnView, takeOwnMove } from "@/lib/focusRescue";
import { SavedNotice } from "@/lib/host/SavedNotice";
import { MissingNotice } from "@/lib/host/MissingNotice";
import { useHostShell } from "@/lib/host/useHostShell";
import { SettingsHost } from "./SettingsSheet";
import { ShortcutsButton } from "./ShortcutsSheet";
import { useApp } from "./store";
import s from "./AppShell.module.css";

const WORKSPACES = [
  { to: "/", label: "Explore", end: true },
  { to: "/experiment", label: "Experiment", end: false },
  { to: "/results", label: "Results", end: false },
];

/** The open stack's experiment and condition: its grandparent and parent folder names. */
export function projectOf(stackPath: string): string {
  const parent = dirname(stackPath);
  const grand = dirname(parent);
  const names = [grand !== parent ? basename(grand) : "", basename(parent)].filter((n) => n && n !== "/");
  return names.join(" / ");
}

/** The document's name: the experiment folder (the open stack's grandparent), else the folder the library
    shows; without a date the folder name ends in (the date shows once, beside it). */
export function documentName(stackPath: string | null, folderPath: string | null): string {
  if (stackPath) {
    const experiment = dirname(dirname(stackPath));
    return projectOf(stackPath).includes(" / ") ? datasetName(experiment) : basename(dirname(stackPath));
  }
  return folderPath && folderPath !== "/" ? datasetName(folderPath) : "";
}

/** "19 Nov 2026" for a file time in seconds. */
export const fileDate = (seconds: number) => fmtDate(new Date(seconds * 1000));

/** The date of the open stack's file, from its folder's listing. */
function useStackDate(stackPath: string | null): string | null {
  const { data } = useFiles(stackPath ? dirname(stackPath) : null);
  const entry = data?.entries.find((e) => e.path === stackPath);
  return entry ? fileDate(entry.modified) : null;
}

/** The left of the top bar: the mark, the document's name and its date. */
function Document() {
  const stack = useApp((st) => st.stackPath);
  const folder = useApp((st) => st.folderPath);
  const date = useStackDate(stack);
  const name = documentName(stack, folder);
  return (
    <div className={s.doc}>
      <BrandMark size={ICON_LG.size} className={s.mark} />
      {/* with no dataset open the mark alone names the app: Home's lockup carries the one wordmark */}
      {name && (
        <span className={s.docName} title={stack ? dirname(stack) : (folder ?? undefined)}>
          {name}
        </span>
      )}
      {name && date && (
        <span className={s.docDate} title="The date of the open stack's file">
          {date}
        </span>
      )}
    </div>
  );
}

/** A route change that leaves focus on the page (Run, a run finishing, Stop) lands it on the new
    view's heading; the first route of the window is left alone, so Tab starts at the top. */
function useLandOnRouteChange() {
  const { pathname, search } = useLocation();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const own = takeOwnMove();
    const t = window.setTimeout(() => landOnView(own));
    return () => window.clearTimeout(t);
  }, [pathname, search]);
}

/** The frame every workspace sits in: the top bar over the workspace. */
export function AppShell() {
  useEffect(() => installFocusRescue(), []);
  useLandOnRouteChange();
  useEffect(() => installChromeMenuGuard(), []);
  const stack = useApp((st) => st.stackPath);
  const folder = useApp((st) => st.folderPath);
  useHostShell(documentName(stack, folder));
  return (
    <div className={s.shell}>
      {/* the desktop app's window is dragged by its top bar (macOS: its buttons sit in it too) */}
      <header className={s.topbar} data-tauri-drag-region>
        <Document />
        <nav className={s.modes} aria-label="Workspaces">
          {WORKSPACES.map((w) => (
            <NavLink key={w.to} to={w.to} end={w.end} className={({ isActive }) => clsx(s.mode, isActive && s.modeOn)}>
              {w.label}
            </NavLink>
          ))}
        </nav>
        <div className={s.right}>
          <JobsIndicator />
          <Tooltip content={SHORTCUTS.palette.label} shortcut="palette">
            <button type="button" className={s.search} aria-label="Search" aria-keyshortcuts={ariaKeys("palette")} onClick={openPalette}>
              <Search {...ICON_LG} aria-hidden="true" />
            </button>
          </Tooltip>
          <ShortcutsButton />
        </div>
      </header>
      <main className={s.main}>
        <Outlet />
      </main>
      <CommandPalette />
      <Announcer />
      <SavedNotice />
      <MissingNotice />
      <SettingsHost />
    </div>
  );
}
