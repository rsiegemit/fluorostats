// The app's commands as the desktop app's menu bar shows them. A command that has a
// keyboard shortcut (lib/shortcuts.ts) presses that shortcut, so the menu and the keys
// run the same handlers; the menu's accelerators are the shortcuts' keys.

import { basename, dirname, fileStem } from "../format";
import { isMac, SHORTCUTS, type ShortcutId } from "../shortcuts";
import type { AppMenu, MenuCommand } from "./types";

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

export interface MenuActions {
  go: (to: string) => void;
  pickFolder: () => void;
  pickStack: () => void;
  showLibrary: () => void;
  run: () => void;
  press: (id: ShortcutId) => void;
  /** The stacks opened lately, newest first, and how to open one again. */
  recent: readonly string[];
  open: (path: string) => void;
}

/** How Open Recent names a stack: "dextran 1 — ALMA 1%", its condition folder telling apart stacks of one name. */
export const recentLabel = (path: string) => `${fileStem(basename(path))} — ${basename(dirname(path))}`;

const shortcut = (id: ShortcutId, label: string, press: (id: ShortcutId) => void): MenuCommand => ({ id, label, accelerator: accelerator(id), run: () => press(id) });

/** File, View and Help; App, Edit and Window are the platform's own (lib/host/tauri.ts). */
export function appMenu(a: MenuActions): AppMenu {
  return {
    file: [
      { id: "openFolder", label: "Open Folder…", accelerator: accelerator("openFolder"), run: a.pickFolder },
      { id: "openStack", label: "Open Stack…", accelerator: "CmdOrCtrl+Shift+O", run: a.pickStack },
      "separator",
      { id: "run", label: "Run the Experiment", accelerator: "CmdOrCtrl+R", run: a.run },
      shortcut("exportRun", "Export the Run’s Tables…", a.press),
    ],
    recent: a.recent.map((path, i) => ({ id: `recent-${i}`, label: recentLabel(path), run: () => a.open(path) })),
    view: [
      { id: "goExplore", label: "Explore", accelerator: "CmdOrCtrl+1", run: () => a.go("/") },
      { id: "goExperiment", label: "Experiment", accelerator: "CmdOrCtrl+2", run: () => a.go("/experiment") },
      { id: "goResults", label: "Results", accelerator: "CmdOrCtrl+3", run: () => a.go("/results") },
      "separator",
      shortcut("palette", "Find a Stack or Command…", a.press),
      { id: "library", label: "Show the Library", accelerator: "CmdOrCtrl+L", run: a.showLibrary },
    ],
    help: [shortcut("shortcuts", "Keyboard Shortcuts", a.press)],
  };
}

/** Run the screen's own "run" button (marked data-command="run") if it shows one that is enabled; else go to Experiment. */
export function runCommand(go: (to: string) => void, root: ParentNode = document): void {
  const button = root.querySelector<HTMLButtonElement>('[data-command="run"]:not([disabled])');
  if (button) button.click();
  else go("/experiment");
}
