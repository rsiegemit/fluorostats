import { NavLink, Outlet, useLocation } from "react-router-dom";
import clsx from "clsx";
import { useFiles } from "@/api/hooks";
import { JobsIndicator } from "@/features/jobs/JobsIndicator";
import { CommandPalette } from "@/features/jobs/CommandPalette";
import { basename, dirname } from "@/lib/format";
import { ShortcutsButton } from "./ShortcutsSheet";
import { StatusBar } from "./StatusBar";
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

/** The document's name: the experiment folder (the open stack's grandparent), else the folder the library shows. */
export function documentName(stackPath: string | null, folderPath: string | null): string {
  if (stackPath) return projectOf(stackPath).split(" / ")[0] ?? "";
  return folderPath ? basename(folderPath).replace(/^\/$/, "") : "";
}

/** "19 Nov 2026" for a file time in seconds. */
export const fileDate = (seconds: number) => new Date(seconds * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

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
      <svg className={s.mark} width="20" height="20" viewBox="0 0 22 22" aria-hidden="true">
        <circle cx="11" cy="11" r="9" fill="none" stroke="var(--ink)" strokeWidth="1.5" />
        <circle cx="11" cy="11" r="3.4" fill="var(--found)" />
      </svg>
      <span className={s.docName} title={stack ? dirname(stack) : (folder ?? undefined)}>
        {name || "FluoroStats"}
      </span>
      {name && date && (
        <span className={s.docDate} title="The date of the open stack's file">
          {date}
        </span>
      )}
    </div>
  );
}

/** The frame every workspace sits in: the top bar, the workspace, and (in Explore, with a stack open) the status bar. */
export function AppShell() {
  const explore = useLocation().pathname === "/";
  const stack = useApp((st) => st.stackPath);
  const status = explore && !!stack;
  return (
    <div className={clsx(s.shell, status && s.withStatus)}>
      <header className={s.topbar}>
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
          <ShortcutsButton />
        </div>
      </header>
      <main className={s.main}>
        <Outlet />
      </main>
      {status && <StatusBar />}
      <CommandPalette />
    </div>
  );
}
