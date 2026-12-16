// Everything the interface asks of where it runs: a browser tab (`browser.ts`) or the
// desktop app's window (`tauri.ts`). Features call `host` (index.ts), never the
// browser's download, window.open or file APIs, nor Tauri, directly.

import type { ReactNode } from "react";

export type Platform = "mac" | "windows" | "linux";

/** The kind of file a chooser offers: "Stacks" with their extensions (no dots). */
export interface FileFilter {
  name: string;
  extensions: string[];
}

/** One command in a menu of the app's menu bar. */
export interface MenuCommand {
  id: string;
  label: string;
  /** Tauri's accelerator form, e.g. "CmdOrCtrl+O". */
  accelerator?: string;
  /** Dimmed when false (the window's own button for it is disabled). */
  enabled?: boolean;
  run: () => void;
}

export type MenuEntry = MenuCommand | "separator";

/** One part of File › Open Recent: "Datasets", "Runs" or "Stacks", newest first. */
export interface RecentGroup {
  title: string;
  items: MenuCommand[];
}

/** The app's own menus; App, Edit and Window hold the platform's standard items around them. */
export interface AppMenu {
  /** The app's own commands (Settings…): in the app menu after About on a Mac, at the end of File elsewhere. */
  app: MenuEntry[];
  file: MenuEntry[];
  /** File › Open Recent: the datasets, runs and stacks opened lately. */
  recent: RecentGroup[];
  /** Open Recent's last item, under its own line: Clear Menu. */
  recentClear?: MenuCommand;
  view: MenuEntry[];
  help: MenuEntry[];
}

/** A question before something that cannot be taken back: its title, one sentence on why, and its two answers. */
export interface Question {
  title: string;
  message: string;
  ok: string;
  cancel: string;
}

/** A newer version of the app than the one running, as its release published it. */
export interface AvailableUpdate {
  version: string;
  /** Its release notes ("" when it has none). */
  notes: string;
  /** Download it, check its signature and install it; `progress` hears the bytes so far and the total when known.
      On Windows the installer takes over and the app quits. */
  install(progress: (done: number, total: number | null) => void): Promise<void>;
}

/** The app's own updates, from its GitHub releases. */
export interface Updates {
  /** The newer version published, or null when this one is the newest; throws when it cannot be asked (offline). */
  check(): Promise<AvailableUpdate | null>;
  /** Quit and open again, as the version installed. */
  relaunch(): Promise<void>;
}

export interface Host {
  /** The desktop app's window, not a browser tab. */
  readonly desktop: boolean;
  /** The app's updates; null where it cannot update itself (a browser tab). */
  readonly updates: Updates | null;
  readonly platform: Platform;
  /** "Show in Finder" / "Show in Explorer" / "Show in Files"; null where a path cannot be shown. */
  readonly revealLabel: string | null;
  /** Ready to use: remembered state is loaded (the desktop app keeps it in the engine). */
  ready(): Promise<void>;
  /** Where the interface remembers things between launches. */
  storage(): Storage | undefined;
  /** The system's folder chooser; null when cancelled, or where there is none (the browser: the library stands in).
      `prompt`: its default button's word where the system lets it be set ("Choose" for a folder to put results in). */
  pickFolder(options?: { title?: string; start?: string | null; prompt?: string }): Promise<string | null>;
  /** The system's file chooser; null when cancelled or where there is none. */
  pickFiles(options: { title: string; filter: FileFilter; multiple?: boolean; start?: string | null }): Promise<string[] | null>;
  /** Save a file the interface made: the system's Save dialog, or a download. The path saved to, the name downloaded, or null when cancelled. */
  saveFile(data: Blob, name: string): Promise<string | null>;
  /** Save a file the engine serves at `url` (a table, a figure, a run's .zip). */
  saveUrl(url: string, name: string): Promise<string | null>;
  /** Open a file (a figure's PDF) in its own app; `url` is where the engine serves it. */
  openFile(path: string, url: string): Promise<void>;
  /** Show a file or folder in Finder or Explorer. */
  reveal(path: string): Promise<void>;
  /** Open a web page in the system's browser. */
  openExternal(url: string): Promise<void>;
  copyText(text: string): Promise<void>;
  /** Connect again: reload the page, or (desktop) restart the engine. */
  reconnect(): void;
  version(): Promise<string>;
  /** The running build's name, as its menus and window say it ("FluoroStats Dev" in a development build of the app). */
  appName(): Promise<string>;
  /** The window's title (the open dataset). */
  setTitle(title: string): void;
  /** Whether an analysis is running, so closing the window can ask first. */
  setBusy(busy: boolean): void;
  /** A run ended (`id`, its job): the desktop app, when its window is not in front, badges and bounces
      its Dock icon and shows a notification of `title` and `body`; elsewhere nothing (the page's toast says it). */
  runFinished(id: string, title: string, body: string): void;
  setMenu(menu: AppMenu): Promise<void>;
  /** Files and folders dropped on the window, as paths; returns the way to stop listening. */
  onDrop(handler: (paths: string[]) => void): () => void;
  /** Paths the system asks the app to open (Open With, the Dock icon, a second launch), those already waiting first; returns the way to stop listening. */
  onOpened(handler: (paths: string[]) => void): () => void;
  /** A short message in the platform's own alert; `error` draws it as one (a save that failed), not as news. */
  notify(message: string, kind?: "info" | "error"): Promise<void>;
  /** A yes-or-no question in the system's own sheet: true for `ok`, false for `cancel`; null where there
      is no such sheet (the browser), so the page asks in place instead. */
  confirm(question: Question): Promise<boolean | null>;
}

/** What a folder picker chooses: a folder, stacks, one file, a table or a run, and what it does with the choice. */
export type PickerMode =
  /** A folder: always the one in view (a click on a sub-folder only highlights it; a double-click or Enter opens it). */
  /** `data`: the folder a run reads its data from, when choosing where it writes: never opened in, and said to be data. */
  | { kind: "folder"; onPick: (path: string) => void; action?: string; summary?: (folder: string) => ReactNode; data?: string | null }
  /** `noun`: what one is called (`sampleNoun`), "stack" when not given. */
  | { kind: "stacks"; onPick: (paths: string[]) => void; noun?: string }
  | { kind: "stack"; onPick: (path: string) => void }
  /** One image or stack, 2D images included (e.g. a label image). */
  | { kind: "file"; onPick: (path: string) => void }
  /** One table (a CSV). */
  | { kind: "table"; onPick: (path: string) => void }
  /** A run folder (one holding run_config.json); the GUI's work folder is browsable too. */
  | { kind: "run"; onPick: (path: string) => void };
