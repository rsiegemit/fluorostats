import { useEffect, useRef } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import clsx from "clsx";
import { useDataset, useFiles, useJobs, useRun } from "@/api/hooks";
import { browsedElsewhere, datasetOf } from "@/lib/dataset";
import { useDatasetOf } from "@/features/jobs/useTreeStacks";
import { JobsIndicator } from "@/features/jobs/JobsIndicator";
import { CommandPalette } from "@/features/jobs/CommandPalette";
import { openPalette } from "@/features/jobs/usePaletteShortcuts";
import { ActionMenu, Announcer, BrandMark, Tooltip } from "@/components";
import { ariaKeys, SHORTCUTS, WORKSPACES as WORKSPACE_NAMES } from "@/lib/shortcuts";
import { Menu as MenuIcon, Search, Settings } from "lucide-react";
import { host } from "@/lib/host";
import { ICON_LG } from "@/components/icon";
import { basename, dirname } from "@/lib/format";
import { datasetName, fmtDate, isAnalysisKind } from "@/lib/runName";
import { setDataFolders } from "@/lib/host/dataFolders";
import { installChromeMenuGuard } from "@/lib/chromeMenu";
import { installFocusRescue, landOnView, takeOwnMove } from "@/lib/focusRescue";
import { SavedNotice } from "@/lib/host/SavedNotice";
import { MissingNotice } from "@/lib/host/MissingNotice";
import { useHostShell } from "@/lib/host/useHostShell";
import { pressShortcut } from "@/lib/host/appMenu";
import { openSettings, SettingsHost } from "./SettingsSheet";
import { HelpHost } from "./HelpSheet";
import { ShortcutsButton } from "./ShortcutsSheet";
import { recordTitle, resultsDataFolder, resultsDocumentName, recordDataFolder } from "./resultsDocument";
import { useApp } from "./store";
import s from "./AppShell.module.css";

const WORKSPACES = [
  { to: "/", label: WORKSPACE_NAMES.explore, end: true },
  { to: "/experiment", label: WORKSPACE_NAMES.experiment, end: false },
  { to: "/results", label: WORKSPACE_NAMES.results, end: false },
];

/** The open stack's experiment and condition: its grandparent and parent folder names. */
export function projectOf(stackPath: string): string {
  const parent = dirname(stackPath);
  const grand = dirname(parent);
  const names = [grand !== parent ? basename(grand) : "", basename(parent)].filter((n) => n && n !== "/");
  return names.join(" / ");
}

/** The document's name: the open stack's dataset (`datasetOf`: its experiment folder, never a library
    root), else the folder the library shows; without a date the folder name ends in (the date shows once, beside it). */
export function documentName(stackPath: string | null, folderPath: string | null, roots: readonly string[] = [], siblings: readonly string[] | null = null, granted: readonly string[] = []): string {
  if (stackPath) return datasetName(datasetOf(stackPath, roots, siblings, granted));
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

/** The document's name: on Results the open run's (`resultsDocumentName`), else the open stack's dataset
    (`useDatasetOf`), else the folder the library shows, as once the library has gone to another dataset
    (`browsedElsewhere`). `run` says the name is a run's, whose date is not the stack's. */
function useDocumentName(stack: string | null, folder: string | null): { name: string; run: boolean } {
  const dataset = useDatasetOf(stack);
  const { pathname, search } = useLocation();
  const onResults = pathname.startsWith("/results");
  const { data: jobs } = useJobs();
  const params = new URLSearchParams(search);
  // the dataset of the run's data, by the engine's rule (a file name under the folder stands for its stacks): a
  // one-condition run read its condition's folder, and is named after the dataset holding it
  // a results folder opened from disk is named by the dataset its record read, else by its record's title
  const opened = onResults && !params.get("job") && !params.get("tablePath") ? params.get("path") : null;
  const { data: openedRun } = useRun(opened);
  const recorded = opened ? recordDataFolder(openedRun?.config) : null;
  const read = onResults ? (resultsDataFolder(params, jobs) ?? recorded) : null;
  const { data: runDataset } = useDataset(read ? `${read}/_` : null);
  const run = onResults ? resultsDocumentName(params, jobs, runDataset?.path ?? null, recordTitle(openedRun?.config), recorded) : null;
  if (run) return { name: run, run: true };
  return { name: dataset && !browsedElsewhere(dataset, folder) ? datasetName(dataset) : documentName(null, folder), run: false };
}

/** Keep the desktop Save dialog told of the folders of data in hand (`setDataFolders`): the open stack's dataset and
    folder, the folder the library shows, and the data every listed analysis run read. */
function useKnownDataFolders(stack: string | null, folder: string | null) {
  const dataset = useDatasetOf(stack);
  const { data: jobs } = useJobs();
  const read = (jobs ?? []).flatMap((j) => (isAnalysisKind(j.kind) && j.source ? [j.source] : []));
  const key = [dataset, stack ? dirname(stack) : null, folder, ...read].join("\n");
  useEffect(() => setDataFolders(key.split("\n")), [key]);
}

/** The left of the top bar: the mark, the document's name and its date. */
function Document() {
  const stack = useApp((st) => st.stackPath);
  const folder = useApp((st) => st.folderPath);
  const { name, run } = useDocumentName(stack, folder);
  const stackDate = useStackDate(stack);
  const date = run ? null : stackDate;
  return (
    <div className={s.doc}>
      <BrandMark size={ICON_LG.size} className={s.mark} />
      {/* with no dataset open the mark alone names the app: Home's lockup carries the one wordmark */}
      {name && (
        <span className={s.docName} title={run ? name : stack ? dirname(stack) : (folder ?? undefined)}>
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

/** At 300 % and 400 % zoom (≤ 480 CSS px) the top bar's workspaces, Search and "?" fold into one
    menu, so none is cut off (WCAG 1.4.10); wider, this menu is not shown. */
function NarrowMenu() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const here = (w: (typeof WORKSPACES)[number]) => (w.end ? pathname === w.to : pathname.startsWith(w.to));
  return (
    <span className={s.narrow}>
      <ActionMenu
        label="Workspaces and tools"
        icon={<MenuIcon {...ICON_LG} />}
        items={[
          ...WORKSPACES.map((w) => ({ key: w.to, label: w.label, checked: here(w), onSelect: () => navigate(w.to) })),
          { key: "search", label: "Search…", shortcut: "palette", group: true, onSelect: openPalette },
          { key: "shortcuts", label: "Keyboard shortcuts", shortcut: "shortcuts", onSelect: () => pressShortcut("shortcuts") },
          { key: "settings", label: "Settings…", shortcut: "settings", onSelect: openSettings },
        ]}
      />
    </span>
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
  useHostShell(useDocumentName(stack, folder).name);
  useKnownDataFolders(stack, folder);
  const { pathname } = useLocation();
  return (
    <div className={s.shell}>
      {/* the desktop app's window is dragged, and zoomed by a double-click, from anywhere in its top bar but
          its controls ("deep": the document's name and the empty bar around it too; macOS: its buttons sit in it) */}
      <header className={s.topbar} data-tauri-drag-region="deep">
        <Document />
        {/* links, kept so on purpose (r13 desktop X15): each workspace is its own page and address (⌘1–⌘3 and Back go
            there), marked aria-current="page"; tabs would promise a tab panel on this page and arrow keys between them */}
        <nav className={s.modes} aria-label="Workspaces">
          {WORKSPACES.map((w) => (
            <NavLink key={w.to} to={w.to} end={w.end} className={({ isActive }) => clsx(s.mode, isActive && s.modeOn)}>
              {w.label}
            </NavLink>
          ))}
        </nav>
        <div className={s.right}>
          <JobsIndicator />
          <Tooltip content={SHORTCUTS.palette.label} shortcut="palette" className={s.wide}>
            <button type="button" className={s.search} aria-label="Search" aria-keyshortcuts={ariaKeys("palette")} onClick={openPalette}>
              <Search {...ICON_LG} aria-hidden="true" />
            </button>
          </Tooltip>
          <ShortcutsButton className={s.wide} />
          {/* the desktop app keeps Settings… in its app menu; a browser tab has no menu bar, so it sits here */}
          {!host.desktop && (
            <Tooltip content={SHORTCUTS.settings.label} shortcut="settings" className={s.wide}>
              <button type="button" className={s.search} aria-label="Settings" aria-keyshortcuts={ariaKeys("settings")} onClick={openSettings}>
                <Settings {...ICON_LG} aria-hidden="true" />
              </button>
            </Tooltip>
          )}
          <NarrowMenu />
        </div>
      </header>
      <main className={s.main}>
        <Outlet />
      </main>
      <CommandPalette />
      <Announcer location={pathname} />
      <SavedNotice />
      <MissingNotice />
      <SettingsHost />
      <HelpHost />
    </div>
  );
}
