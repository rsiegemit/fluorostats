// The interface in the desktop app's window (desktop/src-tauri): native open and save
// dialogs, the menu bar, files dropped from Finder or Explorer, Show in Finder, and the
// window's title. Saving goes through the shell's `save_file` command, which shows the
// Save dialog itself, so the page can write only where the user chose.

import { getName, getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Menu, MenuItem, PredefinedMenuItem, Submenu, type PredefinedMenuItemOptions } from "@tauri-apps/api/menu";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ask, message, open } from "@tauri-apps/plugin-dialog";
import { openPath, openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";
import { CLOSE_WINDOW, ZOOM_KEYS, type ZoomStep } from "./menuKeys";
import { platformOf } from "./browser";
import { APP_NAME } from "@/lib/appName";
import { loadPrefs, PrefsStorage, sendPrefs } from "./prefsStorage";
import { DATA_HEADER, dataFoldersHeader } from "./dataFolders";
import type { AppMenu, AvailableUpdate, Host, MenuCommand, MenuEntry, Platform } from "./types";

/** Said once when the engine refuses or cannot take a change of the remembered settings. */
const PREFS_UNSAVED = "Your settings could not be saved. They are kept while the app is open and saved again with your next change; if the app closes first, they are lost.";

const REVEAL: Record<Platform, string> = { mac: "Show in Finder", windows: "Show in Explorer", linux: "Show in Files" };

type Predefined = PredefinedMenuItemOptions["item"];

/** The words a Mac app's View menu gives full screen (the menu library's default reads "Toggle Full Screen"; r13 desktop L6). */
const FULL_SCREEN = "Enter Full Screen";

const predefined = (item: Predefined) => PredefinedMenuItem.new(item === "Fullscreen" ? { item, text: FULL_SCREEN } : { item });

const entryItem = (e: MenuEntry) =>
  e === "separator" ? predefined("Separator") : MenuItem.new({ id: e.id, text: e.label, accelerator: e.accelerator, enabled: e.enabled ?? true, action: () => e.run() });

const dimmed = (id: string, text: string) => MenuItem.new({ id, text, enabled: false });

async function submenu(text: string, entries: MenuEntry[], standard: Predefined[] = []) {
  const own = await Promise.all(entries.map(entryItem));
  const rest = await Promise.all(standard.map(predefined));
  return Submenu.new({ text, items: [...own, ...rest] });
}

/** File › Open Recent, after Open Stack…: datasets, runs and stacks, each under its dimmed title; or a dimmed line saying there are none yet. */
async function openRecent(recent: AppMenu["recent"], clear?: AppMenu["recentClear"]) {
  const groups = recent.filter((g) => g.items.length);
  if (!groups.length) return Submenu.new({ text: "Open Recent", items: [await dimmed("recent-none", "No Recent Items")] });
  const parts = await Promise.all(
    groups.map(async (g, i) => [...(i ? [await predefined("Separator")] : []), await dimmed(`recent-${g.title}`, g.title), ...(await Promise.all(g.items.map(entryItem)))]),
  );
  // the platform's last item, under a line of its own
  const tail = clear ? [await predefined("Separator"), await entryItem(clear)] : [];
  return Submenu.new({ text: "Open Recent", items: [...parts.flat(), ...tail] });
}

async function fileMenu(menu: AppMenu, mac: boolean) {
  // elsewhere the app's own commands (Settings…) end File, before Close and Quit
  const entries: MenuEntry[] = [...menu.file, "separator", ...(mac || !menu.app.length ? [] : [...menu.app, "separator" as const])];
  const own = await Promise.all(entries.map(entryItem));
  const at = menu.file.findIndex((e) => e !== "separator" && e.id === "openStack") + 1;
  // a Mac's Close Window is the app's own (CLOSE_WINDOW): closing goes through the shell as the window's close button does
  const rest = mac
    ? [await entryItem({ ...CLOSE_WINDOW, run: () => void getCurrentWindow().close() })]
    : await Promise.all((["CloseWindow", "Quit"] as Predefined[]).map(predefined));
  const items = at > 0 ? [...own.slice(0, at), await openRecent(menu.recent, menu.recentClear), ...own.slice(at)] : own;
  return Submenu.new({ text: "File", items: [...items, ...rest] });
}

/** A Mac's app menu: About, the app's own commands (Settings…), then the system's. */
async function macAppMenu(own: MenuEntry[]) {
  const about = await predefined({ About: null });
  const mine = own.length ? await Promise.all(["separator" as const, ...own].map(entryItem)) : [];
  const rest = await Promise.all((["Separator", "Services", "Separator", "Hide", "HideOthers", "ShowAll", "Separator", "Quit"] as Predefined[]).map(predefined));
  return Submenu.new({ text: APP_NAME, items: [about, ...mine, ...rest] });
}

const zoom = (step: ZoomStep) => void invoke(IPC.zoom, { step });

/** View's last own items: the window's zoom. */
const ZOOM_ITEMS: MenuEntry[] = ZOOM_KEYS.map(({ step, ...item }) => ({ ...item, run: () => zoom(step) }));

let zoomKeys = false;
/** Whether a key press is ⌘+ (Ctrl+ elsewhere): the "+" typed, or ⇧ with the "=" key, which is how WebKit
    reports a real ⌘⇧= (the key under the shift, not the "+" it types). */
export const isZoomInKey = (e: KeyboardEvent, mac: boolean) =>
  (e.key === "+" || (e.code === "Equal" && e.shiftKey)) && !e.altKey && (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);

/** ⌘+ (⇧⌘=), the one zoom key the menu does not catch: an item carries one accelerator, and the shell's accelerators name keys, not the "+" they type. ⌘=, ⌘− and ⌘0 are left to the menu, so no press zooms twice. Once per page. */
function listenZoomKeys(mac: boolean): void {
  if (zoomKeys) return;
  zoomKeys = true;
  window.addEventListener("keydown", (e) => {
    if (!isZoomInKey(e, mac)) return;
    e.preventDefault();
    zoom("in");
  });
}

let helpKey: (() => void) | null = null;
/** Whether a key press is ⌘? (Ctrl+? elsewhere): the "?" typed with the command key. */
export const isHelpKey = (e: KeyboardEvent, mac: boolean) => e.key === "?" && !e.altKey && (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);

/** ⌘? from the page as well as the menu: macOS may keep ⌘? for its Help search, so the item's accelerator never fires;
    a press the menu took never reaches the page, so Help never opens twice. Once per page; `run` is the latest. */
function listenHelpKey(run: () => void, mac: boolean): void {
  const first = helpKey === null;
  helpKey = run;
  if (!first) return;
  window.addEventListener("keydown", (e) => {
    if (!isHelpKey(e, mac)) return;
    e.preventDefault();
    helpKey?.();
  });
}

/** The menu bar: the platform's App, Edit and Window menus around the app's File, View and Help. */
export async function buildMenu(menu: AppMenu, platform: Platform): Promise<Menu> {
  const mac = platform === "mac";
  const app = mac ? [await macAppMenu(menu.app)] : [];
  const file = await fileMenu(menu, mac);
  const edit = await submenu("Edit", [], ["Undo", "Redo", "Separator", "Cut", "Copy", "Paste", "SelectAll"]);
  const view = await submenu("View", [...menu.view, "separator", ...ZOOM_ITEMS, "separator"], ["Fullscreen"]);
  const windowMenu = await submenu("Window", [], mac ? ["Minimize", "Zoom", "Separator", "BringAllToFront"] : ["Minimize", "Maximize"]);
  const help = await submenu("Help", menu.help);
  return Menu.new({ items: [...app, file, edit, view, windowMenu, help] });
}

/** The file name a response's Content-Disposition gives (RFC 5987 `filename*` first), or "". */
export function dispositionName(header: string | null): string {
  const star = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(header ?? "");
  if (star) return decodeURIComponent(star[1]!.trim().replace(/^"|"$/g, ""));
  return /filename="?([^";]+)"?/i.exec(header ?? "")?.[1]?.trim() ?? "";
}

/** The shell's commands, as desktop/shell.env names them (CMD_*; tests/test_gui_desktop.py holds them to one set). */
const IPC = { save: "save_file", busy: "set_busy", restart: "restart_engine", takeOpened: "take_opened", zoom: "zoom_window", finished: "run_finished", choose: "choose_folder" } as const;
/** The shell's word that paths wait to be opened (opened.rs OPEN_PATHS_EVENT). */
const OPEN_PATHS_EVENT = "open-paths";
/** The header save_file reads the file's name from (save.rs NAME_HEADER). */
const NAME_HEADER = "x-file-name";

const picked = (value: string | string[] | null) => (Array.isArray(value) ? (value[0] ?? null) : value);

/** Typing goes to the page again once a system sheet (Open, Save) closes, as in a native app. */
async function refocus(): Promise<void> {
  await getCurrentWindow().setFocus();
  await getCurrentWebview().setFocus();
}

/** `value`, after giving the page the keyboard back. */
async function thenRefocus<T>(value: Promise<T>): Promise<T> {
  try {
    return await value;
  } finally {
    await refocus().catch(() => undefined);
  }
}

/** The system's folder chooser; one to put something in says so on the Mac's sheet ("Choose", choose.rs), whose
    dialog plugin's button only says "Open". */
async function pickFolder(platform: Platform, options: Parameters<Host["pickFolder"]>[0]): Promise<string | null> {
  if (options?.prompt && platform === "mac") return thenRefocus(invoke<string | null>(IPC.choose, { title: options.title ?? "", start: options.start ?? null, prompt: options.prompt }));
  return picked(await thenRefocus(open({ directory: true, title: options?.title, defaultPath: options?.start ?? undefined })));
}

/** The update the app's release endpoint offers (tauri.conf.json plugins.updater), or null when this version is the newest. */
export async function checkUpdate(): Promise<AvailableUpdate | null> {
  const update = await check();
  if (!update) return null;
  return {
    version: update.version,
    notes: update.body ?? "",
    install: (progress) => {
      let done = 0;
      let total: number | null = null;
      return update.downloadAndInstall((e) => {
        if (e.event === "Started") total = e.data.contentLength ?? null;
        else if (e.event === "Progress") done += e.data.chunkLength;
        progress(done, total);
      });
    },
  };
}

// the data folders go with it: a save into one is asked about first, and never remembered as the next start
const saveFile = async (data: Blob, name: string) =>
  thenRefocus(invoke<string | null>(IPC.save, new Uint8Array(await data.arrayBuffer()), { headers: { [NAME_HEADER]: encodeURIComponent(name), [DATA_HEADER]: dataFoldersHeader() } }));

export function tauriHost(): Host {
  const platform = platformOf();
  let storage: PrefsStorage | undefined;
  return {
    desktop: true,
    updates: { check: checkUpdate, relaunch },
    platform,
    revealLabel: REVEAL[platform],
    ready: async () => {
      storage = new PrefsStorage(await loadPrefs(), sendPrefs, () => void message(PREFS_UNSAVED, { title: APP_NAME, kind: "error" }));
      listenZoomKeys(platform === "mac");
      window.addEventListener("pagehide", () => void storage?.flush());
    },
    storage: () => storage,
    pickFolder: (options) => pickFolder(platform, options),
    pickFiles: async ({ title, filter, multiple, start }) => {
      const chosen = await thenRefocus(open({ title, multiple: !!multiple, defaultPath: start ?? undefined, filters: [filter] }));
      return chosen === null ? null : [chosen].flat();
    },
    saveFile,
    saveUrl: async (url, name) => {
      const res = await fetch(url, { credentials: "same-origin" });
      if (!res.ok) throw new Error(`${name || "The file"} could not be read`);
      // an empty name takes the one the engine gives (a run's .zip is named after the run)
      return saveFile(await res.blob(), name || dispositionName(res.headers.get("content-disposition")) || "download");
    },
    openFile: (path) => openPath(path),
    reveal: (path) => revealItemInDir(path),
    openExternal: (url) => openUrl(url),
    copyText: (text) => navigator.clipboard.writeText(text),
    reconnect: () => void invoke(IPC.restart),
    version: () => getVersion(),
    appName: () => getName(),
    setTitle: (title) => void getCurrentWindow().setTitle(title),
    setBusy: (busy) => void invoke(IPC.busy, { busy }),
    runFinished: (id, title, body) => void invoke(IPC.finished, { id, title, body }),
    setMenu: async (menu) => {
      const help = menu.help.find((h): h is MenuCommand => typeof h !== "string" && h.id === "help");
      if (help) listenHelpKey(help.run, platform === "mac");
      await (await buildMenu(menu, platform)).setAsAppMenu();
    },
    onDrop: (handler) => {
      const listening = getCurrentWebview().onDragDropEvent((event) => {
        if (event.payload.type === "drop" && event.payload.paths.length) handler(event.payload.paths);
      });
      return () => void listening.then((stop) => stop());
    },
    onOpened: (handler) => {
      const take = async () => {
        const paths = await invoke<string[]>(IPC.takeOpened);
        if (paths.length) handler(paths);
      };
      const listening = listen(OPEN_PATHS_EVENT, () => void take());
      void take();
      return () => void listening.then((stop) => stop());
    },
    notify: (text, kind = "info") => message(text, { title: APP_NAME, kind }).then(() => undefined),
    confirm: (q) => thenRefocus(ask(q.message, { title: q.title, kind: "warning", okLabel: q.ok, cancelLabel: q.cancel })),
  };
}
