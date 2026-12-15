import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useModKey } from "../useModKey";
import { accelerator, appMenu, menuShortcuts, pressShortcut, RECENT_SHOWN, runCommand, OPEN_TABLE_ROUTE } from "./appMenu";
import type { MenuCommand, MenuEntry } from "./types";

describe("accelerator", () => {
  it("carries ⌘/Ctrl shortcuts into the menu, and not sequences or single keys", () => {
    expect(accelerator("palette")).toBe("CmdOrCtrl+K");
    expect(accelerator("openFolder")).toBe("CmdOrCtrl+O");
    expect(accelerator("goExplore")).toBeUndefined();
    expect(accelerator("viewSlice")).toBeUndefined();
  });
});

describe("pressShortcut", () => {
  it("presses ⌘ on a Mac and Ctrl elsewhere, so the shortcut's own handler runs", () => {
    const seen: KeyboardEvent[] = [];
    const target = new EventTarget();
    target.addEventListener("keydown", (e) => seen.push(e as KeyboardEvent));
    pressShortcut("palette", true, target);
    pressShortcut("palette", false, target);
    pressShortcut("shortcuts", true, target);
    expect(seen.map((e) => [e.key, e.metaKey, e.ctrlKey])).toEqual([
      ["k", true, false],
      ["k", false, true],
      ["?", false, false],
    ]);
  });

  it("reaches the handlers of lib/useModKey", () => {
    const action = vi.fn();
    renderHook(() => useModKey("e", action));
    pressShortcut("exportRun");
    expect(action).toHaveBeenCalledTimes(1);
  });
});

describe("appMenu", () => {
  const actions = {
    go: vi.fn(),
    pickFolder: vi.fn(),
    pickStack: vi.fn(),
    showLibrary: vi.fn(),
    run: vi.fn(),
    runBlocked: false,
    hasRunnable: true,
    canSave: true,
    canExport: true,
    press: vi.fn(),
    settings: vi.fn(),
    help: vi.fn(),
    recent: { datasets: [{ path: "/d", label: "Dextran" }], runs: [{ id: "j1", title: "Dextran — bright regions" }], stacks: ["/d/Agar 1%/dextran 1.oib"] },
    open: vi.fn(),
    openRun: vi.fn(),
    clearRecent: vi.fn(),
  };
  const menu = appMenu(actions);
  const all = [...menu.app, ...menu.file, ...menu.view, ...menu.help].filter((e): e is MenuCommand => e !== "separator");
  const byId = (id: string) => all.find((c) => c.id === id)!;

  it("maps each command to its action with ⌘ accelerators", () => {
    expect(all.map((c) => [c.id, c.accelerator])).toEqual([
      ["settings", "CmdOrCtrl+,"],
      ["openFolder", "CmdOrCtrl+O"],
      ["openStack", "CmdOrCtrl+Shift+O"],
      ["openTable", undefined],
      ["saveExperiment", "CmdOrCtrl+S"],
      ["run", "CmdOrCtrl+R"],
      ["exportRun", "CmdOrCtrl+E"],
      ["goExplore", "CmdOrCtrl+1"],
      ["goExperiment", "CmdOrCtrl+2"],
      ["goResults", "CmdOrCtrl+3"],
      ["palette", "CmdOrCtrl+K"],
      ["library", "CmdOrCtrl+L"],
      ["help", "CmdOrCtrl+Shift+/"],
      ["shortcuts", undefined],
    ]);
    all.forEach((c) => c.run());
    // Open Table… opens any CSV for statistics, agreement, a trend or a join
    expect(actions.go.mock.calls).toEqual([[OPEN_TABLE_ROUTE], ["/"], ["/experiment"], ["/results"]]);
    expect(actions.press.mock.calls).toEqual([["saveExperiment"], ["exportRun"], ["palette"], ["shortcuts"]]);
    for (const f of [actions.pickFolder, actions.pickStack, actions.showLibrary, actions.run, actions.settings, actions.help]) expect(f).toHaveBeenCalledTimes(1);
    expect(byId("openFolder").label).toBe("Open Folder…");
    expect(byId("settings").label).toBe("Settings…");
    expect(byId("help").label).toBe("FluoroStats Help");
  });

  it("dims Run and Save Experiment exactly when the window's own buttons are disabled", () => {
    expect(byId("run").enabled).toBe(true);
    expect(byId("saveExperiment").enabled).toBe(true);
    const blocked = appMenu({ ...actions, runBlocked: true, canSave: false });
    const file = blocked.file.filter((e): e is MenuCommand => e !== "separator");
    expect(file.find((c) => c.id === "run")!.enabled).toBe(false);
    expect(file.find((c) => c.id === "saveExperiment")!.enabled).toBe(false);
    // nothing set up to run: Run would only show Experiment, so it is dimmed wherever the window is
    const empty = appMenu({ ...actions, hasRunnable: false }).file.filter((e): e is MenuCommand => e !== "separator");
    expect(empty.find((c) => c.id === "run")!.enabled).toBe(false);
  });

  it("puts Check for Updates… in the app menu on a Mac and in Help elsewhere, only where the app updates itself", () => {
    const checkUpdates = vi.fn();
    const ids = (entries: readonly MenuEntry[]) => entries.map((e) => (e === "separator" ? e : e.id));
    const mac = appMenu({ ...actions, checkUpdates }, true);
    expect(ids(mac.app)).toEqual(["settings", "checkUpdates"]);
    expect(ids(mac.help)).toEqual(["help", "shortcuts"]);
    const windows = appMenu({ ...actions, checkUpdates }, false);
    expect(ids(windows.app)).toEqual(["settings"]);
    expect(ids(windows.help)).toEqual(["help", "shortcuts", "separator", "checkUpdates"]);
    const item = windows.help.find((e): e is MenuCommand => e !== "separator" && e.id === "checkUpdates")!;
    expect(item.label).toBe("Check for Updates…");
    item.run();
    expect(checkUpdates).toHaveBeenCalledOnce();
    // a browser tab has no updates: no item anywhere
    expect([...ids(appMenu(actions, false).help), ...ids(appMenu(actions, true).app)]).not.toContain("checkUpdates");
  });

  it("dims Export Tables… while no run is shown to export", () => {
    expect(byId("exportRun").enabled).toBe(true);
    const none = appMenu({ ...actions, canExport: false }).file.filter((e): e is MenuCommand => e !== "separator");
    expect(none.find((c) => c.id === "exportRun")!.enabled).toBe(false);
  });

  it("lists recent datasets, runs and stacks under Open Recent, each opening what it names", () => {
    expect(menu.recent.map((g) => [g.title, g.items.map((c) => c.label)])).toEqual([
      ["Datasets", ["Dextran"]],
      ["Runs", ["Dextran — bright regions"]],
      ["Stacks", ["dextran 1 — Agar 1%"]],
    ]);
    menu.recent.forEach((g) => g.items[0]!.run());
    expect(actions.open.mock.calls).toEqual([["/d"], ["/d/Agar 1%/dextran 1.oib"]]);
    expect(actions.openRun).toHaveBeenCalledWith("j1");
    // the platform's last item empties it
    expect(menu.recentClear?.label).toBe("Clear Menu");
    menu.recentClear!.run();
    expect(actions.clearRecent).toHaveBeenCalledOnce();
  });

  it("names its commands as a Mac menu does: a verb and a noun in title case, an ellipsis where more is asked", () => {
    expect(["openFolder", "run", "exportRun", "palette", "library"].map((id) => byId(id).label)).toEqual(["Open Folder…", "Run Experiment", "Export Tables…", "Find Stack or Command…", "Show Library"]);
  });

  it("lists at most a few of each", () => {
    const stacks = Array.from({ length: RECENT_SHOWN + 3 }, (_, i) => `/d/c/s${i}.tif`);
    const many = appMenu({ ...actions, recent: { ...actions.recent, stacks } });
    expect(many.recent[2]!.items).toHaveLength(RECENT_SHOWN);
  });
});

describe("menuShortcuts", () => {
  it("lists every menu command with keys, by its menu and its words, from the entries the menu bar is built from", () => {
    const mac = menuShortcuts(true);
    expect(mac).toContainEqual({ label: "FluoroStats › Settings…", keys: ["mod", ","] });
    expect(mac).toContainEqual({ label: "File › Open Stack…", keys: ["mod", "Shift", "O"] });
    expect(mac).toContainEqual({ label: "File › Run Experiment", keys: ["mod", "R"] });
    expect(mac).toContainEqual({ label: "File › Close Window", keys: ["mod", "W"] });
    expect(mac).toContainEqual({ label: "View › Experiment", keys: ["mod", "2"] });
    expect(mac).toContainEqual({ label: "View › Show Library", keys: ["mod", "L"] });
    // the window's zoom, apart from the viewer's own zoom of the image
    expect(mac).toContainEqual({ label: "View › Zoom In", keys: ["mod", "="] });
    expect(mac).toContainEqual({ label: "View › Zoom Out", keys: ["mod", "-"] });
    expect(mac).toContainEqual({ label: "View › Actual Size", keys: ["mod", "0"] });
    // ⌘? for Help, as every Mac app; nothing without keys (Open Table…)
    expect(mac).toContainEqual({ label: "Help › FluoroStats Help", keys: ["mod", "Shift", "/"] });
    expect(mac.some((m) => m.label.endsWith("Open Table…"))).toBe(false);
    expect(mac).toHaveLength(16);
  });

  it("puts Settings… in File off a Mac, where the system's own Close Window is used", () => {
    const other = menuShortcuts(false);
    expect(other).toContainEqual({ label: "File › Settings…", keys: ["mod", ","] });
    expect(other.some((m) => m.label.startsWith("FluoroStats ›") || m.label === "File › Close Window")).toBe(false);
  });
});

describe("runCommand", () => {
  it("presses the screen's enabled run button, else goes to Experiment", () => {
    const root = document.createElement("div");
    const go = vi.fn();
    runCommand(go, root);
    expect(go).toHaveBeenCalledWith("/experiment");
    root.innerHTML = '<button data-command="run" disabled></button>';
    runCommand(go, root);
    expect(go).toHaveBeenCalledTimes(2);
    const click = vi.fn();
    root.innerHTML = '<button data-command="run"></button>';
    root.querySelector("button")!.addEventListener("click", click);
    runCommand(go, root);
    expect(click).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledTimes(2);
  });
});
