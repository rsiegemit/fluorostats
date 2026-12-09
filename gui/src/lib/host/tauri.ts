// The interface in the desktop app's window (desktop/src-tauri): native open and save
// dialogs, the menu bar, files dropped from Finder or Explorer, Show in Finder, and the
// window's title. Saving goes through the shell's `save_file` command, which shows the
// Save dialog itself, so the page can write only where the user chose.

import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { Menu, MenuItem, PredefinedMenuItem, Submenu, type PredefinedMenuItemOptions } from "@tauri-apps/api/menu";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { message, open } from "@tauri-apps/plugin-dialog";
import { openPath, openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { platformOf } from "./browser";
import { loadPrefs, PrefsStorage, sendPrefs } from "./prefsStorage";
import type { AppMenu, Host, MenuEntry, Platform } from "./types";

const REVEAL: Record<Platform, string> = { mac: "Show in Finder", windows: "Show in Explorer", linux: "Show in Files" };

type Predefined = PredefinedMenuItemOptions["item"];

const predefined = (item: Predefined) => PredefinedMenuItem.new({ item });

const entryItem = (e: MenuEntry) =>
  e === "separator" ? predefined("Separator") : MenuItem.new({ id: e.id, text: e.label, accelerator: e.accelerator, action: () => e.run() });

async function submenu(text: string, entries: MenuEntry[], standard: Predefined[] = []) {
  const own = await Promise.all(entries.map(entryItem));
  const rest = await Promise.all(standard.map(predefined));
  return Submenu.new({ text, items: [...own, ...rest] });
}

/** File › Open Recent, after Open Stack…: the recent stacks, or a dimmed line saying there are none yet. */
async function openRecent(recent: AppMenu["recent"]) {
  const items = recent.length ? await Promise.all(recent.map(entryItem)) : [await MenuItem.new({ id: "recent-none", text: "No Recent Stacks", enabled: false })];
  return Submenu.new({ text: "Open Recent", items });
}

async function fileMenu(menu: AppMenu, mac: boolean) {
  const own = await Promise.all([...menu.file, "separator" as const].map(entryItem));
  const at = menu.file.findIndex((e) => e !== "separator" && e.id === "openStack") + 1;
  const rest = await Promise.all((mac ? ["CloseWindow"] : ["CloseWindow", "Quit"]).map((i) => predefined(i as Predefined)));
  const items = at > 0 ? [...own.slice(0, at), await openRecent(menu.recent), ...own.slice(at)] : own;
  return Submenu.new({ text: "File", items: [...items, ...rest] });
}

/** The menu bar: the platform's App, Edit and Window menus around the app's File, View and Help. */
export async function buildMenu(menu: AppMenu, platform: Platform): Promise<Menu> {
  const mac = platform === "mac";
  const app = mac ? [await submenu("FluoroStats", [], [{ About: null }, "Separator", "Services", "Separator", "Hide", "HideOthers", "ShowAll", "Separator", "Quit"])] : [];
  const file = await fileMenu(menu, mac);
  const edit = await submenu("Edit", [], ["Undo", "Redo", "Separator", "Cut", "Copy", "Paste", "SelectAll"]);
  const view = await submenu("View", [...menu.view, "separator"], ["Fullscreen"]);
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

/** The shell's commands (main.rs generate_handler!, build.rs AppManifest; the splash calls restart_engine too). */
const IPC = { save: "save_file", busy: "set_busy", restart: "restart_engine" } as const;
/** The header save_file reads the file's name from (save.rs NAME_HEADER). */
const NAME_HEADER = "x-file-name";

const picked = (value: string | string[] | null) => (Array.isArray(value) ? (value[0] ?? null) : value);

export function tauriHost(): Host {
  const platform = platformOf();
  let storage: PrefsStorage | undefined;
  const saveFile = async (data: Blob, name: string) =>
    invoke<string | null>(IPC.save, new Uint8Array(await data.arrayBuffer()), { headers: { [NAME_HEADER]: encodeURIComponent(name) } });

  return {
    desktop: true,
    platform,
    revealLabel: REVEAL[platform],
    ready: async () => {
      storage = new PrefsStorage(await loadPrefs(), sendPrefs);
      window.addEventListener("pagehide", () => void storage?.flush());
    },
    storage: () => storage,
    pickFolder: async (options) => picked(await open({ directory: true, title: options?.title, defaultPath: options?.start ?? undefined })),
    pickFiles: async ({ title, filter, multiple, start }) => {
      const chosen = await open({ title, multiple: !!multiple, defaultPath: start ?? undefined, filters: [filter] });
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
    setTitle: (title) => void getCurrentWindow().setTitle(title),
    setBusy: (busy) => void invoke(IPC.busy, { busy }),
    setMenu: async (menu) => {
      await (await buildMenu(menu, platform)).setAsAppMenu();
    },
    onDrop: (handler) => {
      const listening = getCurrentWebview().onDragDropEvent((event) => {
        if (event.payload.type === "drop" && event.payload.paths.length) handler(event.payload.paths);
      });
      return () => void listening.then((stop) => stop());
    },
    notify: (text) => message(text, { title: "FluoroStats", kind: "info" }).then(() => undefined),
  };
}
