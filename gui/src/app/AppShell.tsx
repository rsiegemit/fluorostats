import { NavLink, Outlet } from "react-router-dom";
import { Search } from "lucide-react";
import clsx from "clsx";
import { Kbd } from "@/components";
import { JobsIndicator } from "@/features/jobs/JobsIndicator";
import { CommandPalette, openCommandPalette } from "@/features/jobs/CommandPalette";
import { basename, dirname } from "@/lib/format";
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

function Project() {
  const stack = useApp((st) => st.stackPath);
  const folder = useApp((st) => st.folderPath);
  // the open stack's experiment and condition, else the folder the library shows
  const text = stack ? projectOf(stack) : folder ? projectOf(`${folder}/_`) : "";
  if (!text) return <span />;
  return (
    <span className={s.project} title={stack ? dirname(stack) : (folder ?? "")}>
      {text}
    </span>
  );
}

/** The frame every workspace sits in: top bar, the workspace, the status bar. */
export function AppShell() {
  return (
    <div className={s.shell}>
      <header className={s.topbar}>
        <a className={s.brand} href="/" aria-label="FluoroStats home">
          <svg width="20" height="20" viewBox="0 0 32 32" aria-hidden="true">
            {/* brand chrome uses the accent tokens, never the reserved finding-magenta */}
            <circle cx="13" cy="14" r="7.5" fill="var(--ok)" opacity=".92" />
            <circle cx="20.5" cy="19.5" r="5.5" fill="none" stroke="var(--accent)" strokeWidth="2.2" />
          </svg>
          <span>FluoroStats</span>
        </a>
        <Project />
        <nav className={s.workspaces} aria-label="Workspaces">
          {WORKSPACES.map((w) => (
            <NavLink key={w.to} to={w.to} end={w.end} className={({ isActive }) => clsx(s.ws, isActive && s.wsOn)}>
              {w.label}
            </NavLink>
          ))}
        </nav>
        <button type="button" className={s.search} onClick={openCommandPalette}>
          <Search size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>Open a stack, run an analysis…</span>
          <span className={s.searchKeys}>
            <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
          </span>
        </button>
        <div className={s.right}>
          <JobsIndicator />
        </div>
      </header>
      <main className={s.main}>
        <Outlet />
      </main>
      <StatusBar />
      <CommandPalette />
    </div>
  );
}
