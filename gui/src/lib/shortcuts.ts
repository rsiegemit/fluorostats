// Every keyboard shortcut the app answers to, named once. The shortcuts sheet ("?")
// lists them and tooltips show their keys from here; the key handlers themselves live
// with the views they drive (useViewerKeys, useViewShortcuts, usePaletteShortcuts,
// usePreviewKey, useExportKey), and each one ignores keys typed into a text field.

import { platformOf } from "./host/browser";
import { safeLocalStorage } from "./storage";

/** A key as written on a key cap; "mod" is ⌘ on a Mac and Ctrl elsewhere. */
export type Key = string;

export interface Shortcut {
  /** What it does, as a short verb phrase. */
  label: string;
  /** Pressed together, in order. */
  keys: Key[];
  /** Pressed one after the other (e.g. G then E), instead of together. */
  sequence?: boolean;
  /** Another key that does the same. */
  alt?: Key[];
  /** The desktop app's menu keys for it, listed first there. */
  menu?: Key[];
}

interface ShortcutGroup {
  title: string;
  items: ShortcutId[];
}

/** The three workspaces, as the top bar, the View menu and the shortcuts name them. */
export const WORKSPACES = { explore: "Explore", experiment: "Experiment", results: "Results" } as const;

export const SHORTCUTS = {
  palette: { label: "Find a stack or command", keys: ["mod", "K"] },
  shortcuts: { label: "Show these shortcuts", keys: ["?"] },
  goExplore: { label: `Go to ${WORKSPACES.explore}`, keys: ["G", "E"], sequence: true, menu: ["mod", "1"] },
  goExperiment: { label: `Go to ${WORKSPACES.experiment}`, keys: ["G", "X"], sequence: true, menu: ["mod", "2"] },
  goResults: { label: `Go to ${WORKSPACES.results}`, keys: ["G", "R"], sequence: true, menu: ["mod", "3"] },
  openFolder: { label: "Open a folder", keys: ["mod", "O"] },
  viewSlice: { label: "Slice", keys: ["Q"] },
  viewSides: { label: "Side views", keys: ["W"] },
  view3d: { label: "3D", keys: ["E"] },
  outlines: { label: "Outlines of what was found", keys: ["O"] },
  planeXY: { label: "Slice (XY)", keys: ["Z"] },
  planeXZ: { label: "Side view along X (XZ)", keys: ["Y"] },
  planeYZ: { label: "Side view along Y (YZ)", keys: ["X"] },
  projection: { label: "Maximum projection", keys: ["M"] },
  channel: { label: "Show or hide channel 1 to 9", keys: ["1–9"] },
  autoContrast: { label: "Auto-contrast the shown channels", keys: ["A"] },
  prevStack: { label: "Previous stack", keys: ["J"] },
  nextStack: { label: "Next stack", keys: ["K"] },
  deeper: { label: "One slice deeper", keys: ["↓"], alt: ["."] },
  shallower: { label: "One slice back", keys: ["↑"], alt: [","] },
  tenPlanes: { label: "Ten slices at a time", keys: ["Shift", "↑"], alt: ["Shift", "↓"] },
  firstLast: { label: "First or last slice", keys: ["Home"], alt: ["End"] },
  zoomIn: { label: "Zoom the image in", keys: ["+"] },
  zoomOut: { label: "Zoom the image out", keys: ["−"] },
  fit: { label: "Fit to window", keys: ["F"] },
  pan: { label: "Pan: hold and drag", keys: ["Space"] },
  compareAdd: { label: "Add a stack from the rail", keys: ["mod", "Click"] },
  compareEnd: { label: "Stop comparing", keys: ["Esc"] },
  view3dReset: { label: "Reset the 3D view", keys: ["R"] },
  view3dTop: { label: "Look from the top", keys: ["Shift", "1"] },
  view3dSide: { label: "Look from the side", keys: ["Shift", "2"] },
  view3dOblique: { label: "Look at an angle", keys: ["Shift", "3"] },
  refreshPreview: { label: "Update the preview", keys: ["Enter"] },
  exportRun: { label: "Export the run's tables", keys: ["mod", "E"] },
  saveExperiment: { label: "Save the experiment", keys: ["mod", "S"] },
  undoRemove: { label: "Undo leaving out stacks or removing a condition", keys: ["mod", "Z"] },
  stackArrows: { label: "Move among a condition's stacks", keys: ["Arrow keys"] },
  stackMove: { label: "Move a stack along its condition, or to another", keys: ["Alt", "Arrow keys"] },
  stackMenu: { label: "Open a stack's menu", keys: ["Shift", "F10"] },
  stackRename: { label: "Rename a stack", keys: ["F2"] },
  stackLeaveOut: { label: "Leave a stack out of the run", keys: ["Delete"] },
  settings: { label: "Settings", keys: ["mod", ","] },
  help: { label: "Help", keys: ["mod", "?"] },
} satisfies Record<string, Shortcut>;

export type ShortcutId = keyof typeof SHORTCUTS;

/** The sheet's groups, in the order it shows them. */
export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  { title: "Anywhere", items: ["palette", "shortcuts", "help", "settings", "openFolder", "goExplore", "goExperiment", "goResults"] },
  { title: "Viewing a stack", items: ["viewSlice", "viewSides", "view3d", "outlines", "projection", "channel", "autoContrast"] },
  // the plane keys name the axis the slice is cut along, a scheme of their own beside the view keys
  { title: "Which way a slice is cut", items: ["planeXY", "planeXZ", "planeYZ"] },
  { title: "Moving through stacks", items: ["prevStack", "nextStack", "deeper", "shallower", "tenPlanes", "firstLast", "zoomIn", "zoomOut", "fit", "pan"] },
  { title: "Comparing stacks", items: ["compareAdd", "compareEnd"] },
  { title: "3D view", items: ["view3dReset", "view3dTop", "view3dSide", "view3dOblique"] },
  { title: "Analysis and results", items: ["refreshPreview", "saveExperiment", "undoRemove", "exportRun"] },
  { title: "Stacks in an experiment", items: ["stackArrows", "stackMove", "stackMenu", "stackRename", "stackLeaveOut"] },
];

/** Whether a key pressed with focus on `target` was typed into a text field, where no shortcut applies. */
export const typingIn = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || !!target.closest("input, textarea, select, [contenteditable='true']"));

/** Where single-key shortcuts (letters, digits, + and −) act: the element carrying this attribute
    (the viewer, the stack rail) and everything inside it. Elsewhere a stray letter (speech input
    saying a word) changes nothing (WCAG 2.1.4). */
const SINGLE_KEY_SCOPE = "data-single-keys";

const SINGLE_KEYS_STORE = "fluorostats.singleKeys";

/** Whether the app-wide single-key shortcuts (? and G then a letter) are on; the person can turn them off. */
export function singleKeysOn(storage: Storage | undefined = safeLocalStorage()): boolean {
  try {
    return storage?.getItem(SINGLE_KEYS_STORE) !== "off";
  } catch {
    return true;
  }
}

export function setSingleKeys(on: boolean, storage: Storage | undefined = safeLocalStorage()): void {
  try {
    storage?.setItem(SINGLE_KEYS_STORE, on ? "on" : "off");
  } catch {
    /* blocked storage: the choice lasts this session only */
  }
}

/** Whether a single key pressed with focus on `target` is the viewer's or the rail's: focus is in one and not in a text field. */
export const inSingleKeyScope = (target: EventTarget | null) =>
  singleKeysOn() && target instanceof Element && !typingIn(target) && !!target.closest(`[${SINGLE_KEY_SCOPE}]`);

/** Whether this is a Mac, where "mod" is ⌘. */
export function isMac(platform: string = typeof navigator === "undefined" ? "" : navigator.platform): boolean {
  return platformOf(platform) === "mac";
}

/** A key as its cap reads on this platform. */
export const capOf = (key: Key, mac: boolean = isMac()) => (key === "mod" ? (mac ? "⌘" : "Ctrl") : key);

/** The shortcut as words for aria-keyshortcuts ("Meta+K", "G E"). */
export function ariaKeys(id: ShortcutId, mac: boolean = isMac()): string {
  const s: Shortcut = SHORTCUTS[id];
  const name = (k: Key) => (k === "mod" ? (mac ? "Meta" : "Control") : k === "↑" ? "ArrowUp" : k === "↓" ? "ArrowDown" : k === "−" ? "-" : k === "Esc" ? "Escape" : k);
  return s.sequence ? s.keys.map(name).join(" ") : s.keys.map(name).join("+");
}
