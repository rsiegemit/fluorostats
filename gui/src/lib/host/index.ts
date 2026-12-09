// The one `host`: the desktop app's window when the page runs inside it, else a browser tab.

import { isTauri } from "@tauri-apps/api/core";
import { browserHost } from "./browser";
import { tauriHost } from "./tauri";
import type { Host } from "./types";

export type { AppMenu, Host, MenuCommand, MenuEntry, Platform, RecentGroup } from "./types";

/** Whether this page runs in the desktop app's window. */
export const inDesktopApp = (): boolean => typeof window !== "undefined" && (isTauri() || "__TAURI_INTERNALS__" in window);

export const host: Host = inDesktopApp() ? tauriHost() : browserHost();

/** Mark the page with where it runs (`data-host`, `data-platform`), which desktop.css reads.
    (Chrome selection and the page menu are refused everywhere: base.css, lib/chromeMenu.) */
export function installHost(h: Host = host, root: HTMLElement = document.documentElement): void {
  root.dataset.host = h.desktop ? "desktop" : "browser";
  root.dataset.platform = h.platform;
}
