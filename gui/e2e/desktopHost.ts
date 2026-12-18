// The desktop app's host, stood in for in a browser: the page takes itself for the app's window (lib/host/tauri.ts)
// and the shell's commands answer as the app's would. The Open sheet returns the paths `choose` queues, the
// window's title is kept for `windowTitle`, and the app's remembered state (/api/prefs) lives with the test, so a
// reload is a relaunch and no other test sees it.

import type { Page } from "@playwright/test";

/** Make `page` the desktop app's window, before its first load. `sheetAnswer`: how the system's question sheets
    (`host.confirm`: Stop the run?, …) are answered, Cancel unless asked otherwise. */
export async function asDesktopApp(page: Page, { sheetAnswer = "cancel" }: { sheetAnswer?: "ok" | "cancel" } = {}): Promise<void> {
  let prefs: Record<string, string> = {};
  await page.route("**/api/prefs", async (route) => {
    if (route.request().method() === "POST") {
      const changes = route.request().postDataJSON() as Record<string, string | null>;
      const kept = Object.entries({ ...prefs, ...changes }).filter((e): e is [string, string] => e[1] !== null);
      prefs = Object.fromEntries(kept);
    }
    await route.fulfill({ json: prefs });
  });
  // the engine here is a browser's, which keeps to its roots: the folders chosen already lie inside them
  await page.route("**/api/roots/grant", async (route) => route.fulfill({ response: await route.fetch({ url: route.request().url().replace(/\/grant$/, ""), method: "GET" }) }));
  await page.addInitScript((answer: "ok" | "cancel") => {
    type Callback = (payload: unknown) => void;
    const w = window as unknown as Record<string, unknown> & { __picks: string[]; __title: string; __opened: string[]; __open: (paths: string[]) => void; __sheets: { message: string; buttons: unknown }[] };
    const callbacks = new Map<number, Callback>();
    // the page's listeners of the shell's events, by the id `listen` returned
    const listeners = new Map<number, { event: string; handler: number }>();
    let next = 1;
    w.__picks = [];
    w.__title = "";
    w.__opened = [];
    w.__sheets = [];
    // as the shell does when the system hands it paths (Open With, the Dock icon, `open -a`): they wait for `take_opened`, and the page is told
    w.__open = (paths) => {
      w.__opened.push(...paths);
      for (const { event, handler } of listeners.values()) if (event === "open-paths") callbacks.get(handler)?.({ event, id: 0, payload: null });
    };
    w.isTauri = true;
    w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
    w.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
      plugins: { path: { sep: "/", delimiter: ":" } },
      callbacks,
      transformCallback: (callback: Callback) => {
        callbacks.set(next, callback);
        return next++;
      },
      unregisterCallback: (id: number) => callbacks.delete(id),
      runCallback: (id: number, data: unknown) => callbacks.get(id)?.(data),
      convertFileSrc: (path: string) => path,
      invoke: async (cmd: string, args: Record<string, unknown> | undefined) => {
        switch (cmd) {
          case "plugin:dialog|open":
          case "choose_folder":
            // the system's sheets: an Open sheet, or the Mac's for a folder to put results in (choose.rs)
            return w.__picks.shift() ?? null;
          case "plugin:window|set_title":
            w.__title = String(args?.value ?? "");
            return null;
          case "plugin:menu|new":
            return [next++, String(next)];
          case "plugin:event|listen": {
            const id = next++;
            listeners.set(id, { event: String(args?.event), handler: Number(args?.handler) });
            return id;
          }
          case "plugin:event|unlisten":
            listeners.delete(Number(args?.eventId));
            return null;
          case "take_opened":
            return w.__opened.splice(0);
          case "plugin:dialog|message": {
            // a sheet (`ask`, `confirm`, `message`): the label of its OK button, or of Cancel, as the plugin's Rust answers
            const buttons = args?.buttons as string | { OkCancelCustom?: [string, string]; OkCustom?: string } | undefined;
            w.__sheets.push({ message: String(args?.message ?? ""), buttons });
            if (buttons && typeof buttons === "object" && buttons.OkCancelCustom) return buttons.OkCancelCustom[answer === "ok" ? 0 : 1];
            if (buttons === "YesNo") return answer === "ok" ? "Yes" : "No";
            if (buttons && typeof buttons === "object" && buttons.OkCustom) return buttons.OkCustom; // one button: always it
            return answer === "ok" ? "Ok" : "Cancel";
          }
          case "plugin:app|version":
            return "0.0.0";
          case "plugin:app|name":
            return "FluoroStats";
          default:
            return null;
        }
      },
    };
  }, sheetAnswer);
}

/** Queue `path` as what the next Open sheet returns. */
export const choose = (page: Page, path: string) => page.evaluate((p) => (window as unknown as { __picks: string[] }).__picks.push(p), path);

/** Hand `paths` to the app as the system does (Open With, the Dock icon, `open -a`): the shell's `open-paths` event, then `take_opened`. */
export const opened = (page: Page, ...paths: string[]) => page.evaluate((p) => (window as unknown as { __open: (paths: string[]) => void }).__open(p), paths);

/** The title the app gave its window. */
export const windowTitle = (page: Page) => page.evaluate(() => (window as unknown as { __title: string }).__title);

/** The sheets the app showed so far: each its message and buttons, as the dialog plugin was asked. */
export const sheets = (page: Page) => page.evaluate(() => (window as unknown as { __sheets: { message: string; buttons: unknown }[] }).__sheets);
