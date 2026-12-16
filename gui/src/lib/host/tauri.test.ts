import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The Tauri APIs, mocked: each records how the desktop host called it.
const calls = vi.hoisted(() => ({
  invoke: vi.fn(),
  open: vi.fn(),
  message: vi.fn(),
  ask: vi.fn(),
  openPath: vi.fn(),
  openUrl: vi.fn(),
  reveal: vi.fn(),
  setTitle: vi.fn(),
  version: vi.fn(),
  dragDrop: vi.fn(),
  unlisten: vi.fn(),
  menuNew: vi.fn(),
  submenuNew: vi.fn(),
  itemNew: vi.fn(),
  predefinedNew: vi.fn(),
  setAsAppMenu: vi.fn(),
  windowFocus: vi.fn(),
  windowClose: vi.fn(),
  webviewFocus: vi.fn(),
  listen: vi.fn(),
  check: vi.fn(),
  relaunch: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: calls.invoke, isTauri: () => false }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: calls.version }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ setTitle: calls.setTitle, setFocus: calls.windowFocus, close: calls.windowClose }) }));
vi.mock("@tauri-apps/api/webview", () => ({ getCurrentWebview: () => ({ onDragDropEvent: calls.dragDrop, setFocus: calls.webviewFocus }) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: calls.listen }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: calls.open, message: calls.message, ask: calls.ask }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openPath: calls.openPath, openUrl: calls.openUrl, revealItemInDir: calls.reveal }));
vi.mock("@tauri-apps/plugin-updater", () => ({ check: calls.check }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: calls.relaunch }));
vi.mock("@tauri-apps/api/menu", () => ({
  Menu: { new: calls.menuNew },
  Submenu: { new: calls.submenuNew },
  MenuItem: { new: calls.itemNew },
  PredefinedMenuItem: { new: calls.predefinedNew },
}));

import { buildMenu, dispositionName, isHelpKey, isZoomInKey, tauriHost } from "./tauri";
import { setDataFolders } from "./dataFolders";
import type { AppMenu } from "./types";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  calls.message.mockResolvedValue(undefined);
  vi.stubGlobal("fetch", fetchMock);
  calls.itemNew.mockImplementation(async (o: { text: string }) => ({ kind: "item", text: o.text, o }));
  calls.predefinedNew.mockImplementation(async (o: { item: unknown }) => ({ kind: "predefined", item: o.item }));
  calls.submenuNew.mockImplementation(async (o: { text: string; items: unknown[] }) => ({ kind: "submenu", ...o }));
  calls.menuNew.mockImplementation(async (o: { items: unknown[] }) => ({ ...o, setAsAppMenu: calls.setAsAppMenu }));
  calls.dragDrop.mockResolvedValue(calls.unlisten);
  calls.listen.mockResolvedValue(calls.unlisten);
  calls.windowFocus.mockResolvedValue(undefined);
  calls.webviewFocus.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllGlobals());

describe("the desktop host", () => {
  it("is the desktop, with the platform's word for showing a file", () => {
    const host = tauriHost();
    expect(host.desktop).toBe(true);
    expect(host.revealLabel).toMatch(/^Show in (Finder|Explorer|Files)$/);
  });

  it("chooses a folder to put results in on a sheet whose button says Choose on a Mac, the plugin's elsewhere (r13 desktop R17)", async () => {
    const platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    calls.invoke.mockResolvedValueOnce("/home/me/out");
    expect(await tauriHost().pickFolder({ title: "Save results in", start: "/home/me", prompt: "Choose" })).toBe("/home/me/out");
    expect(calls.invoke).toHaveBeenLastCalledWith("choose_folder", { title: "Save results in", start: "/home/me", prompt: "Choose" });
    expect(calls.open).not.toHaveBeenCalled();
    platform.mockReturnValue("Win32");
    calls.open.mockResolvedValueOnce("C:\\out");
    expect(await tauriHost().pickFolder({ title: "Save results in", prompt: "Choose" })).toBe("C:\\out");
    expect(calls.open).toHaveBeenLastCalledWith({ directory: true, title: "Save results in", defaultPath: undefined });
    platform.mockRestore();
  });

  it("picks folders and files with the system's choosers", async () => {
    const host = tauriHost();
    calls.open.mockResolvedValueOnce("/home/me/data");
    expect(await host.pickFolder({ title: "Open", start: "/home/me" })).toBe("/home/me/data");
    expect(calls.open).toHaveBeenLastCalledWith({ directory: true, title: "Open", defaultPath: "/home/me" });
    calls.open.mockResolvedValueOnce(null);
    expect(await host.pickFolder()).toBeNull();

    calls.open.mockResolvedValueOnce(["/a.oib", "/b.oib"]);
    const filter = { name: "Stacks", extensions: ["oib"] };
    expect(await host.pickFiles({ title: "Add", filter, multiple: true })).toEqual(["/a.oib", "/b.oib"]);
    expect(calls.open).toHaveBeenLastCalledWith({ title: "Add", multiple: true, defaultPath: undefined, filters: [filter] });
    calls.open.mockResolvedValueOnce("/c.oib");
    expect(await host.pickFiles({ title: "One", filter, start: "/d" })).toEqual(["/c.oib"]);
    calls.open.mockResolvedValueOnce(null);
    expect(await host.pickFiles({ title: "None", filter })).toBeNull();
  });

  it("gives the page the keyboard back once a system sheet closes, chosen, cancelled or failed", async () => {
    const host = tauriHost();
    calls.open.mockResolvedValueOnce("/home/me/data");
    await host.pickFolder();
    expect(calls.windowFocus).toHaveBeenCalledTimes(1);
    expect(calls.webviewFocus).toHaveBeenCalledTimes(1);
    calls.open.mockResolvedValueOnce(null);
    await host.pickFiles({ title: "t", filter: { name: "n", extensions: [] } });
    calls.invoke.mockResolvedValueOnce(null);
    await host.saveFile({ arrayBuffer: async () => new ArrayBuffer(0) } as Blob, "a.csv");
    expect(calls.webviewFocus).toHaveBeenCalledTimes(3);
    calls.open.mockRejectedValueOnce(new Error("no dialog"));
    calls.webviewFocus.mockRejectedValueOnce(new Error("gone"));
    await expect(host.pickFolder()).rejects.toThrow("no dialog");
    expect(calls.webviewFocus).toHaveBeenCalledTimes(4);
  });

  it("opens what the system hands over: the paths waiting first, then each time the shell says more came", async () => {
    const host = tauriHost();
    const handler = vi.fn();
    calls.invoke.mockResolvedValueOnce(["/data/Gels"]).mockResolvedValueOnce([]).mockResolvedValueOnce(["/data/a.oib"]);
    const stop = host.onOpened(handler);
    await vi.waitFor(() => expect(handler).toHaveBeenCalledWith(["/data/Gels"]));
    expect(calls.invoke).toHaveBeenCalledWith("take_opened");
    expect(calls.listen).toHaveBeenCalledWith("open-paths", expect.any(Function));
    const more = calls.listen.mock.calls[0]![1] as () => void;
    more();
    more();
    await vi.waitFor(() => expect(handler).toHaveBeenCalledWith(["/data/a.oib"]));
    expect(handler).toHaveBeenCalledTimes(2);
    stop();
    await vi.waitFor(() => expect(calls.unlisten).toHaveBeenCalled());
  });

  it("saves through the shell's save_file, naming the file and the data folders it must ask about in headers", async () => {
    const host = tauriHost();
    setDataFolders(["/data/Gel study", null, "/data/Gel study", "/data/Größe 2"]);
    calls.invoke.mockResolvedValueOnce("/home/me/Fig 1.svg");
    const svg = { arrayBuffer: async () => new TextEncoder().encode("<svg/>").buffer } as Blob;
    const saved = await host.saveFile(svg, "Fig 1.svg");
    expect(saved).toBe("/home/me/Fig 1.svg");
    const [command, body, options] = calls.invoke.mock.calls[0]!;
    expect(command).toBe("save_file");
    expect(new TextDecoder().decode(body as Uint8Array)).toBe("<svg/>");
    expect(options).toEqual({ headers: { "x-file-name": "Fig%201.svg", "x-data-folders": "%2Fdata%2FGel%20study,%2Fdata%2FGr%C3%B6%C3%9Fe%202" } });
    setDataFolders([]);
  });

  it("saves a file the engine serves, and says when it cannot be read", async () => {
    const host = tauriHost();
    fetchMock.mockResolvedValueOnce(new Response("a,b"));
    calls.invoke.mockResolvedValueOnce(null);
    expect(await host.saveUrl("/api/raw?path=t.csv", "t.csv")).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith("/api/raw?path=t.csv", { credentials: "same-origin" });
    fetchMock.mockResolvedValueOnce(new Response("", { status: 404 }));
    await expect(host.saveUrl("/api/raw?path=gone", "gone.csv")).rejects.toThrow("gone.csv could not be read");
    fetchMock.mockResolvedValueOnce(new Response("", { status: 404 }));
    await expect(host.saveUrl("/api/run/zip", "")).rejects.toThrow("The file could not be read");
  });

  it("names a file the engine names when the interface gives no name", async () => {
    const host = tauriHost();
    fetchMock.mockResolvedValueOnce(new Response("zip", { headers: { "content-disposition": 'attachment; filename="Gels run.zip"' } }));
    calls.invoke.mockResolvedValueOnce("/home/me/Gels run.zip");
    await host.saveUrl("/api/run/zip?path=r", "");
    expect(calls.invoke.mock.calls[0]![2]).toEqual({ headers: { "x-file-name": "Gels%20run.zip", "x-data-folders": "" } });
    fetchMock.mockResolvedValueOnce(new Response("zip"));
    calls.invoke.mockResolvedValueOnce(null);
    await host.saveUrl("/api/run/zip?path=r", "");
    expect(calls.invoke.mock.calls[1]![2]).toEqual({ headers: { "x-file-name": "download", "x-data-folders": "" } });
  });

  it("reads file names from Content-Disposition", () => {
    expect(dispositionName('attachment; filename="a b.zip"')).toBe("a b.zip");
    expect(dispositionName("attachment; filename=plain.csv")).toBe("plain.csv");
    expect(dispositionName("attachment; filename*=UTF-8''r%C3%A9sultats.zip; filename=\"x.zip\"")).toBe("résultats.zip");
    expect(dispositionName("attachment")).toBe("");
    expect(dispositionName(null)).toBe("");
  });

  it("opens, reveals and links through the system", async () => {
    const host = tauriHost();
    await host.openFile("/r/fig.pdf", "/api/raw?path=/r/fig.pdf");
    await host.reveal("/r");
    await host.openExternal("https://example.org");
    expect(calls.openPath).toHaveBeenCalledWith("/r/fig.pdf");
    expect(calls.reveal).toHaveBeenCalledWith("/r");
    expect(calls.openUrl).toHaveBeenCalledWith("https://example.org");
  });

  it("tells the shell about the window: title, a running analysis, a restart", async () => {
    const host = tauriHost();
    host.setTitle("Gels — FluoroStats");
    host.setBusy(true);
    host.runFinished("j1", "Gels finished", "Open FluoroStats to see its results.");
    host.reconnect();
    calls.version.mockResolvedValueOnce("0.9.1");
    expect(await host.version()).toBe("0.9.1");
    expect(calls.setTitle).toHaveBeenCalledWith("Gels — FluoroStats");
    expect(calls.invoke).toHaveBeenCalledWith("set_busy", { busy: true });
    expect(calls.invoke).toHaveBeenCalledWith("run_finished", { id: "j1", title: "Gels finished", body: "Open FluoroStats to see its results." });
    expect(calls.invoke).toHaveBeenCalledWith("restart_engine");
  });

  it("hands over the paths of files dropped on the window, and stops listening", async () => {
    const host = tauriHost();
    const handler = vi.fn();
    const stop = host.onDrop(handler);
    const listener = calls.dragDrop.mock.calls[0]![0] as (e: { payload: { type: string; paths?: string[] } }) => void;
    listener({ payload: { type: "enter", paths: ["/x"] } });
    listener({ payload: { type: "drop", paths: [] } });
    listener({ payload: { type: "drop", paths: ["/data/Gels"] } });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(["/data/Gels"]);
    stop();
    await vi.waitFor(() => expect(calls.unlisten).toHaveBeenCalled());
  });

  it("keeps remembered state in the engine and alerts natively", async () => {
    const host = tauriHost();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ k: "v" })));
    await host.ready();
    expect(host.storage()?.getItem("k")).toBe("v");
    await host.notify("Saved");
    expect(calls.message).toHaveBeenCalledWith("Saved", { title: "FluoroStats", kind: "info" });
  });

  it("asks a question in the system's own sheet, then gives the page the keyboard back", async () => {
    calls.ask.mockResolvedValueOnce(true);
    const question = { title: "Stop the run?", message: "No tables are written.", ok: "Stop the run", cancel: "Keep running" };
    expect(await tauriHost().confirm(question)).toBe(true);
    expect(calls.ask).toHaveBeenCalledWith("No tables are written.", { title: "Stop the run?", kind: "warning", okLabel: "Stop the run", cancelLabel: "Keep running" });
    expect(calls.webviewFocus).toHaveBeenCalled();
  });
});

describe("the menu bar", () => {
  const run = vi.fn();
  const menu: AppMenu = {
    app: [{ id: "settings", label: "Settings…", accelerator: "CmdOrCtrl+,", run }],
    file: [
      { id: "openFolder", label: "Open Folder…", accelerator: "CmdOrCtrl+O", run },
      { id: "openStack", label: "Open Stack…", run },
      { id: "run", label: "Run the Experiment", enabled: false, run },
    ],
    recent: [
      { title: "Datasets", items: [{ id: "recent-dataset-0", label: "Gels", run }] },
      { title: "Runs", items: [] },
      { title: "Stacks", items: [{ id: "recent-stack-0", label: "a — A", run }] },
    ],
    view: ["separator"],
    help: [{ id: "shortcuts", label: "Keyboard Shortcuts", run }],
  };

  it("puts the app's menus between the platform's App, Edit and Window menus on a Mac", async () => {
    const m = (await buildMenu(menu, "mac")) as unknown as { items: { text: string; items: { kind: string; text?: string; item?: unknown }[] }[] };
    expect(m.items.map((i) => i.text)).toEqual(["FluoroStats", "File", "Edit", "View", "Window", "Help"]);
    const [app, file, edit] = m.items;
    expect(app!.items.map((i) => i.item)).toContain("Quit");
    // About, then Settings…, then the system's items
    expect(app!.items[0]).toMatchObject({ item: { About: null } });
    expect(app!.items[2]).toMatchObject({ kind: "item", text: "Settings…" });
    expect(calls.itemNew).toHaveBeenCalledWith(expect.objectContaining({ id: "run", enabled: false }));
    expect(calls.itemNew).toHaveBeenCalledWith(expect.objectContaining({ id: "openFolder", enabled: true }));
    expect(file!.items[0]).toMatchObject({ kind: "item", text: "Open Folder…" });
    // the app's own Close Window, which closes through the shell; not the system's, which brings Close All (⌥⌘W) along
    expect(file!.items.map((i) => i.item)).not.toContain("CloseWindow");
    const close = calls.itemNew.mock.calls.map((c) => c[0] as { id: string; text: string; accelerator: string; action: () => void }).find((o) => o.id === "closeWindow")!;
    expect(close).toMatchObject({ text: "Close Window", accelerator: "CmdOrCtrl+W" });
    expect(file!.items.at(-1)).toMatchObject({ kind: "item", text: "Close Window" });
    close.action();
    expect(calls.windowClose).toHaveBeenCalled();
    expect(edit!.items.map((i) => i.item)).toEqual(["Undo", "Redo", "Separator", "Cut", "Copy", "Paste", "SelectAll"]);
    const opts = calls.itemNew.mock.calls.map((c) => c[0] as { id: string; accelerator: string; action: () => void }).find((o) => o.id === "openFolder")!;
    expect(opts).toMatchObject({ id: "openFolder", accelerator: "CmdOrCtrl+O" });
    opts.action();
    expect(run).toHaveBeenCalled();
  });

  it("offers Open Recent after Open Stack, dimmed while nothing was opened", async () => {
    const m = (await buildMenu(menu, "mac")) as unknown as { items: { text: string; items: { kind: string; text?: string; items?: { text?: string }[] }[] }[] };
    const file = m.items[1]!;
    expect(file.items.slice(0, 3).map((i) => i.text)).toEqual(["Open Folder…", "Open Stack…", "Open Recent"]);
    // each kind under its dimmed title, empty kinds left out
    expect(file.items[2]!.items!.map((i) => i.text)).toEqual(["Datasets", "Gels", undefined, "Stacks", "a — A"]);
    expect(calls.itemNew).toHaveBeenCalledWith(expect.objectContaining({ text: "Datasets", enabled: false }));
    const none = (await buildMenu({ ...menu, recent: [] }, "mac")) as unknown as typeof m;
    expect(none.items[1]!.items[2]!.items).toEqual([expect.objectContaining({ text: "No Recent Items", o: expect.objectContaining({ enabled: false }) })]);
  });

  it("has no App menu elsewhere: Settings… and Quit sit in File", async () => {
    const m = (await buildMenu(menu, "windows")) as unknown as { items: { text: string; items: { text?: string; item?: unknown }[] }[] };
    expect(m.items.map((i) => i.text)).toEqual(["File", "Edit", "View", "Window", "Help"]);
    expect(m.items[0]!.items.map((i) => i.item)).toContain("Quit");
    expect(m.items[0]!.items.map((i) => i.text)).toContain("Settings…");
    const bare = (await buildMenu({ ...menu, app: [] }, "mac")) as unknown as typeof m;
    expect(bare.items[0]!.items.map((i) => i.text)).not.toContain("Settings…");
  });

  it("ends View with Actual Size, Zoom In and Zoom Out, which zoom the window through the shell", async () => {
    const m = (await buildMenu(menu, "mac")) as unknown as { items: { text: string; items: { kind: string; text?: string; item?: unknown; o?: { accelerator?: string; action: () => void } }[] }[] };
    const view = m.items.find((i) => i.text === "View")!;
    const own = view.items.filter((i) => i.kind === "item");
    expect(own.map((i) => [i.text, i.o!.accelerator])).toEqual([
      ["Actual Size", "CmdOrCtrl+0"],
      ["Zoom In", "CmdOrCtrl+="],
      ["Zoom Out", "CmdOrCtrl+-"],
    ]);
    expect(view.items.at(-1)).toMatchObject({ item: "Fullscreen" });
    // worded as a Mac app's, never the library's "Toggle Full Screen" (r13 desktop L6)
    expect(calls.predefinedNew).toHaveBeenCalledWith({ item: "Fullscreen", text: "Enter Full Screen" });
    calls.invoke.mockResolvedValue(1.1);
    own[1]!.o!.action();
    own[2]!.o!.action();
    own[0]!.o!.action();
    expect(calls.invoke.mock.calls).toEqual([
      ["zoom_window", { step: "in" }],
      ["zoom_window", { step: "out" }],
      ["zoom_window", { step: "reset" }],
    ]);
  });

  it("zooms in from ⌘+ too, and leaves ⌘=, ⌘− and ⌘0 to the menu so no press zooms twice", async () => {
    calls.invoke.mockResolvedValue(1);
    const host = tauriHost();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })));
    await host.ready();
    const press = (key: string, mod: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean }) => {
      const e = new KeyboardEvent("keydown", { key, cancelable: true, bubbles: true, ...mod });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    const mod = navigator.platform.startsWith("Mac") ? { metaKey: true } : { ctrlKey: true };
    expect(press("+", { ...mod, shiftKey: true })).toBe(true);
    expect(press("+", { shiftKey: true })).toBe(false);
    expect(press("=", mod)).toBe(false);
    expect(press("-", mod)).toBe(false);
    expect(press("0", mod)).toBe(false);
    expect(press("k", mod)).toBe(false);
    expect(calls.invoke.mock.calls.filter((c) => c[0] === "zoom_window").map((c) => c[1])).toEqual([{ step: "in" }]);
  });

  it("takes a real ⌘⇧= for ⌘+: WebKit reports the = key with Shift, not the + it types", () => {
    const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);
    expect(isZoomInKey(key({ key: "=", code: "Equal", shiftKey: true, metaKey: true }), true)).toBe(true);
    expect(isZoomInKey(key({ key: "+", code: "Equal", shiftKey: true, metaKey: true }), true)).toBe(true);
    // ⌘= is the menu's own, unshifted
    expect(isZoomInKey(key({ key: "=", code: "Equal", metaKey: true }), true)).toBe(false);
    expect(isZoomInKey(key({ key: "=", code: "Equal", shiftKey: true, ctrlKey: true }), false)).toBe(true);
    expect(isZoomInKey(key({ key: "=", code: "Equal", shiftKey: true, metaKey: true }), false)).toBe(false);
    expect(isZoomInKey(key({ key: "=", code: "Equal", shiftKey: true, metaKey: true, altKey: true }), true)).toBe(false);
  });

  it("is set as the app's menu", async () => {
    await tauriHost().setMenu(menu);
    expect(calls.setAsAppMenu).toHaveBeenCalled();
  });

  it("opens Help on ⌘? from the page too, as macOS may keep the key for its Help search", () => {
    const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);
    expect(isHelpKey(key({ key: "?", shiftKey: true, metaKey: true }), true)).toBe(true);
    expect(isHelpKey(key({ key: "?", shiftKey: true }), true)).toBe(false);
    expect(isHelpKey(key({ key: "?", shiftKey: true, ctrlKey: true }), false)).toBe(true);
    expect(isHelpKey(key({ key: "?", shiftKey: true, metaKey: true, altKey: true }), true)).toBe(false);
  });
});

describe("the app's updates", () => {
  it("are the updater plugin's: a newer version with its notes, its download's progress in bytes, and the relaunch", async () => {
    const updates = tauriHost().updates!;
    calls.check.mockResolvedValueOnce(null);
    expect(await updates.check()).toBeNull();
    type Event = { event: "Started"; data: { contentLength?: number } } | { event: "Progress"; data: { chunkLength: number } } | { event: "Finished" };
    const downloadAndInstall = vi.fn(async (on: (e: Event) => void) => {
      on({ event: "Started", data: { contentLength: 30 } });
      on({ event: "Progress", data: { chunkLength: 10 } });
      on({ event: "Progress", data: { chunkLength: 20 } });
      on({ event: "Finished" });
    });
    calls.check.mockResolvedValueOnce({ version: "1.2.0", body: "Faster runs.", downloadAndInstall });
    const update = (await updates.check())!;
    expect([update.version, update.notes]).toEqual(["1.2.0", "Faster runs."]);
    const progress = vi.fn();
    await update.install(progress);
    expect(progress.mock.calls).toEqual([
      [0, 30],
      [10, 30],
      [30, 30],
      [30, 30],
    ]);
    // no notes published: none said, and a download of unknown size has no total
    calls.check.mockResolvedValueOnce({ version: "1.3.0", downloadAndInstall: async (on: (e: Event) => void) => on({ event: "Started", data: {} }) });
    const bare = (await updates.check())!;
    expect(bare.notes).toBe("");
    const unknown = vi.fn();
    await bare.install(unknown);
    expect(unknown).toHaveBeenCalledWith(0, null);
    await updates.relaunch();
    expect(calls.relaunch).toHaveBeenCalledOnce();
  });
});
