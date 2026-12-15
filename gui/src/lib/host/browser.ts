// The interface in a browser tab, as `fluorostats gui` serves it: downloads for saving,
// new tabs for files, no native dialogs, menu bar or file drops (the library and the
// palette stand in for them).

import type { Host, Platform } from "./types";
import { APP_NAME } from "@/lib/appName";

/** How long a download's temporary link lives: long enough for the browser to have started saving. */
const REVOKE_AFTER_MS = 1000;

/** `window.localStorage`, or undefined where reading it throws (blocked storage). */
function localStore(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function platformOf(platform: string = typeof navigator === "undefined" ? "" : navigator.platform): Platform {
  if (/mac|iphone|ipad/i.test(platform)) return "mac";
  return /win/i.test(platform) ? "windows" : "linux";
}

/** Hand `url` to the browser as a download named `name`. */
function download(url: string, name: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function browserHost(): Host {
  return {
    desktop: false,
    updates: null,
    platform: platformOf(),
    revealLabel: null,
    ready: async () => {},
    storage: localStore,
    pickFolder: async () => null,
    pickFiles: async () => null,
    saveFile: async (data, name) => {
      const url = URL.createObjectURL(data);
      download(url, name);
      window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
      return name;
    },
    saveUrl: async (url, name) => {
      // the engine's download names the file itself, which a browser takes over the link's: it is told the name (r15 quant walk N-L1)
      download(name && /[?&]download=true\b/.test(url) ? `${url}&name=${encodeURIComponent(name)}` : url, name);
      return name;
    },
    openFile: async (_path, url) => {
      window.open(url, "_blank", "noopener");
    },
    reveal: async () => {},
    openExternal: async (url) => {
      window.open(url, "_blank", "noopener");
    },
    copyText: (text) => navigator.clipboard.writeText(text),
    reconnect: () => window.location.reload(),
    version: async () => {
      const res = await fetch("/api/health", { credentials: "same-origin" });
      const body: { version?: string } = res.ok ? await res.json() : {};
      return body.version ?? "";
    },
    appName: async () => APP_NAME,
    setTitle: (title) => {
      document.title = title;
    },
    setBusy: () => {},
    runFinished: () => {},
    setMenu: async () => {},
    onDrop: () => () => {},
    onOpened: () => () => {},
    notify: async (message) => {
      window.alert(message);
    },
    confirm: async () => null,
  };
}
