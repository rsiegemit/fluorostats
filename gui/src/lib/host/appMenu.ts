// The app's commands as the desktop app's menu bar shows them. A command that has a
// keyboard shortcut (lib/shortcuts.ts) presses that shortcut, so the menu and the keys
// run the same handlers; the menu's accelerators are the shortcuts' keys.

import { APP_NAME } from "@/lib/appName";
import { basename, dirname, fileStem } from "../format";
import { isMac, SHORTCUTS, WORKSPACES, type ShortcutId } from "../shortcuts";
import { CLOSE_WINDOW, ZOOM_KEYS } from "./menuKeys";
import type { AppMenu, MenuCommand, MenuEntry, RecentGroup } from "./types";

/** Where "Open a table…" (File menu, ⌘K) opens: Results, with the table picker over it. */
export const OPEN_TABLE_ROUTE = "/results?table=1";

/** A shortcut as a menu accelerator ("CmdOrCtrl+K"); none for keys a menu cannot carry (sequences, single keys). */
export function accelerator(id: ShortcutId): string | undefined {
  const s = SHORTCUTS[id];
  if (("sequence" in s && s.sequence) || s.keys[0] !== "mod") return undefined;
  return s.keys.map((k) => (k === "mod" ? "CmdOrCtrl" : k)).join("+");
}

/** Press a shortcut's keys for its handlers (⌘ on a Mac, Ctrl elsewhere). */
export function pressShortcut(id: ShortcutId, mac: boolean = isMac(), target: EventTarget = window): void {
  const keys: readonly string[] = SHORTCUTS[id].keys;
  const mod = keys.includes("mod");
  const key = keys[keys.length - 1]!;
  target.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: key.length === 1 ? key.toLowerCase() : key,
      metaKey: mod && mac,
      ctrlKey: mod && !mac,
      shiftKey: keys.includes("Shift"),
      bubbles: true,
      cancelable: true,
    }),
  );
}

interface MenuActions {
  go: (to: string) => void;
  pickFolder: () => void;
  pickStack: () => void;
  showLibrary: () => void;
  run: () => void;
  /** The window's Run button is shown and disabled, so the menu's Run is dimmed too. */
  runBlocked: boolean;
  /** The experiment being set up has a stack to run; without one Run is dimmed too. */
  hasRunnable: boolean;
  /** Experiment's "Save experiment…" can be used. */
  canSave: boolean;
  /** A run is shown, so Export Tables… has tables to save. */
  canExport: boolean;
  press: (id: ShortcutId) => void;
  /** The settings sheet, and the app's own help (offline, in the window). */
  settings: () => void;
  help: () => void;
  /** The datasets, runs and stacks opened lately, newest first, and how to open each again. */
  recent: { datasets: readonly RecentFolder[]; runs: readonly RecentRun[]; stacks: readonly string[] };
  open: (path: string) => void;
  openRun: (id: string) => void;
  /** Empty Open Recent (its stacks, datasets and runs as listed now). */
  clearRecent: () => void;
  /** Check for Updates…, where the app can update itself (the desktop app). */
  checkUpdates?: () => void;
}

/** A folder in Open Recent, named as the start screen names it. */
interface RecentFolder {
  path: string;
  label: string;
}

/** A run in Open Recent: its job, and its title as Results names it. */
interface RecentRun {
  id: string;
  title: string;
}

/** How many of each kind Open Recent lists. */
export const RECENT_SHOWN = 5;

/** How Open Recent names a stack: "dextran 1 — Agar 1%", its condition folder telling apart stacks of one name. */
const recentLabel = (path: string) => `${fileStem(basename(path))} — ${basename(dirname(path))}`;

const shortcut = (id: ShortcutId, label: string, press: (id: ShortcutId) => void): MenuCommand => ({ id, label, accelerator: accelerator(id), run: () => press(id) });

/** Open Recent: datasets by name, runs by title, stacks by name and condition. */
function recentGroups(a: MenuActions): RecentGroup[] {
  const { datasets, runs, stacks } = a.recent;
  return [
    { title: "Datasets", items: datasets.slice(0, RECENT_SHOWN).map((f, i) => ({ id: `recent-dataset-${i}`, label: f.label, run: () => a.open(f.path) })) },
    { title: "Runs", items: runs.slice(0, RECENT_SHOWN).map((r, i) => ({ id: `recent-run-${i}`, label: r.title, run: () => a.openRun(r.id) })) },
    { title: "Stacks", items: stacks.slice(0, RECENT_SHOWN).map((path, i) => ({ id: `recent-stack-${i}`, label: recentLabel(path), run: () => a.open(path) })) },
  ];
}

/** Help's keys in the menu bar: ⌘? (Ctrl+? elsewhere), "?" being Shift with "/". */
const HELP_ACCELERATOR = "CmdOrCtrl+Shift+/";

/** File, View and Help, and the app menu's Settings…; the rest of App, Edit and Window are the platform's own (lib/host/tauri.ts).
    Check for Updates… is in the app menu on a Mac, in Help elsewhere. */
export function appMenu(a: MenuActions, mac: boolean = isMac()): AppMenu {
  const updates: MenuEntry[] = a.checkUpdates ? [{ id: "checkUpdates", label: "Check for Updates…", run: a.checkUpdates }] : [];
  return {
    app: [{ id: "settings", label: "Settings…", accelerator: accelerator("settings"), run: a.settings }, ...(mac ? updates : [])],
    file: [
      { id: "openFolder", label: "Open Folder…", accelerator: accelerator("openFolder"), run: a.pickFolder },
      { id: "openStack", label: "Open Stack…", accelerator: "CmdOrCtrl+Shift+O", run: a.pickStack },
      { id: "openTable", label: "Open Table…", run: () => a.go(OPEN_TABLE_ROUTE) },
      "separator",
      { ...shortcut("saveExperiment", "Save Experiment…", a.press), enabled: a.canSave },
      { id: "run", label: "Run Experiment", accelerator: "CmdOrCtrl+R", enabled: !a.runBlocked && a.hasRunnable, run: a.run },
      { ...shortcut("exportRun", "Export Tables…", a.press), enabled: a.canExport },
    ],
    recent: recentGroups(a),
    recentClear: { id: "recentClear", label: "Clear Menu", run: a.clearRecent },
    view: [
      { id: "goExplore", label: WORKSPACES.explore, accelerator: "CmdOrCtrl+1", run: () => a.go("/") },
      { id: "goExperiment", label: WORKSPACES.experiment, accelerator: "CmdOrCtrl+2", run: () => a.go("/experiment") },
      { id: "goResults", label: WORKSPACES.results, accelerator: "CmdOrCtrl+3", run: () => a.go("/results") },
      "separator",
      shortcut("palette", "Find Stack or Command…", a.press),
      { id: "library", label: "Show Library", accelerator: "CmdOrCtrl+L", run: a.showLibrary },
    ],
    // ⌘? as every Mac app's Help, written as the keys that type "?" (a menu accelerator names keys, not characters)
    help: [
      { id: "help", label: `${APP_NAME} Help`, accelerator: HELP_ACCELERATOR, run: a.help },
      shortcut("shortcuts", "Keyboard Shortcuts", a.press),
      ...(mac || !updates.length ? [] : ["separator" as const, ...updates]),
    ],
  };
}

/** A menu-bar command with keys, as the keyboard sheet lists it: "View › Zoom In", ["mod", "="]. */
interface MenuShortcut {
  label: string;
  keys: string[];
}

const noop = () => {};
/** The menu with nothing to act on: only its words and keys are read. */
const IDLE: MenuActions = {
  go: noop, pickFolder: noop, pickStack: noop, showLibrary: noop, run: noop, runBlocked: false, hasRunnable: true, canSave: true, canExport: true, press: noop, settings: noop, help: noop,
  recent: { datasets: [], runs: [], stacks: [] }, open: noop, openRun: noop, clearRecent: noop,
};

/** Every command of the menu bar that has keys, read from the entries the menu bar is built from (appMenu,
    ZOOM_KEYS, CLOSE_WINDOW), so the keyboard sheet and the menu cannot disagree. */
export function menuShortcuts(mac: boolean): MenuShortcut[] {
  const menu = appMenu(IDLE);
  const listed = (title: string, entries: readonly (MenuEntry | { label: string; accelerator?: string })[]) =>
    entries.flatMap((e) => (e === "separator" || !e.accelerator ? [] : [{ label: `${title} › ${e.label}`, keys: e.accelerator.split(/\+(?=.)/).map((k) => (k === "CmdOrCtrl" ? "mod" : k)) }]));
  return [
    ...(mac ? listed(APP_NAME, menu.app) : []),
    ...listed("File", [...menu.file, ...(mac ? [CLOSE_WINDOW] : menu.app)]),
    ...listed("View", [...menu.view, ...ZOOM_KEYS]),
    ...listed("Help", menu.help),
  ];
}

/** Run the screen's own "run" button (marked data-command="run") if it shows one that is enabled; else go to Experiment. */
export function runCommand(go: (to: string) => void, root: ParentNode = document): void {
  const button = root.querySelector<HTMLButtonElement>('[data-command="run"]:not([disabled])');
  if (button) button.click();
  else go("/experiment");
}
