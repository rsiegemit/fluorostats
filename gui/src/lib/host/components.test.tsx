import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A desktop host whose system calls are recorded.
const fake = vi.hoisted(() => ({
  desktop: true,
  platform: "mac" as const,
  revealLabel: "Show in Finder",
  pickFolder: vi.fn(),
  pickFiles: vi.fn(),
  saveUrl: vi.fn(),
  saveFile: vi.fn(),
  reveal: vi.fn(),
  notify: vi.fn(async () => {}),
  confirm: vi.fn(async () => null),
}));
vi.mock("./index", () => ({ host: fake }));
vi.mock("@/api/hooks", () => ({
  keys: { roots: ["roots"] },
  useFormats: () => ({ data: [{ name: "OIB", extensions: [".oib"] }] }),
  useRoots: () => ({ data: { roots: ["/home/me"], workdir: "/work" } }),
}));
// the engine makes what the user chose readable (an external drive), unless it refuses it (a whole disk)
const grantRoots = vi.hoisted(() => vi.fn());
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api: { grantRoots } }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ setQueryData: vi.fn() }) }));

import { downloadBlob, SAVED_EVENT } from "../download";
import { ApiError } from "@/api/client";
import { NativePicker, chooserStart } from "./NativePicker";
import { SavedNotice, savedFolder, savedName } from "./SavedNotice";
import { SaveLink } from "./SaveLink";
import type { PickerMode } from "./types";

beforeEach(() => {
  vi.clearAllMocks();
  grantRoots.mockImplementation(async (paths: string[]) => ({ roots: ["/home/me", ...paths.filter((p) => !p.startsWith("/home/me"))], workdir: "/work", start: "/home/me" }));
});
afterEach(() => vi.useRealTimers());

const settle = () => act(async () => {});

describe("where the system's chooser opens", () => {
  const out = { kind: "folder" as const, onPick: () => {}, data: "/d/Gel" };
  it("never in the data a run reads when choosing where it writes", () => {
    expect(chooserStart(out, null, null, "/home/me/Documents")).toBe("/home/me/Documents");
    expect(chooserStart(out, "/d/Gel/A", "/d/Gel", "/home/me/Documents")).toBe("/home/me/Documents");
    expect(chooserStart(out, null, "/home/me/out", "/home/me/Documents")).toBe("/home/me/out");
    expect(chooserStart(out, "/elsewhere", "/home/me/out", null)).toBe("/elsewhere");
    expect(chooserStart(out, "/d/Gel", null, null)).toBeNull();
    // a folder at /d/Gel2 is not inside /d/Gel
    expect(chooserStart(out, "/d/Gel2", null, null)).toBe("/d/Gel2");
  });
  it("where it was asked for when no data is in play", () => {
    expect(chooserStart({ kind: "stack", onPick: () => {} }, "/d/Gel", "/x", "/y")).toBe("/d/Gel");
    expect(chooserStart({ kind: "folder", onPick: () => {} }, undefined, "/x", "/y")).toBeNull();
  });
});

describe("NativePicker", () => {
  const picker = (mode: PickerMode, onCancel = vi.fn()) => {
    render(<NativePicker title="Add stacks" mode={mode} start="/home/me/d" onCancel={onCancel} />);
    return onCancel;
  };

  it("asks the system for stacks and hands them over", async () => {
    const onPick = vi.fn();
    fake.pickFiles.mockResolvedValueOnce(["/home/me/d/a.oib", "/home/me/d/b.oib"]);
    picker({ kind: "stacks", onPick });
    await settle();
    expect(fake.pickFiles).toHaveBeenCalledWith({ title: "Add stacks", filter: { name: "Stacks", extensions: ["oib"] }, multiple: true, start: "/home/me/d" });
    expect(onPick).toHaveBeenCalledWith(["/home/me/d/a.oib", "/home/me/d/b.oib"]);
  });

  it("asks for a folder, a run folder in the work folder too", async () => {
    const onPick = vi.fn();
    fake.pickFolder.mockResolvedValueOnce("/work/jobs/1/output");
    picker({ kind: "run", onPick });
    await settle();
    expect(onPick).toHaveBeenCalledWith("/work/jobs/1/output");
  });

  it("cancels when the user cancels, and refuses a folder outside the readable ones", async () => {
    fake.pickFolder.mockResolvedValueOnce(null);
    const cancelled = picker({ kind: "folder", onPick: vi.fn() });
    await settle();
    expect(cancelled).toHaveBeenCalled();

    // a folder chosen outside the home folder (an external drive) is made readable and handed over
    const onDrive = vi.fn();
    fake.pickFolder.mockResolvedValueOnce("/Volumes/Lab drive");
    picker({ kind: "folder", onPick: onDrive });
    await settle();
    expect(grantRoots).toHaveBeenCalledWith(["/Volumes/Lab drive"]);
    expect(onDrive).toHaveBeenCalledWith("/Volumes/Lab drive");

    // one the engine refuses stays outside, and is said so
    const onPick = vi.fn();
    grantRoots.mockRejectedValueOnce(new ApiError(400, "a whole disk"));
    fake.pickFolder.mockResolvedValueOnce("/Volumes/usb");
    const refused = picker({ kind: "folder", onPick });
    await settle();
    expect(onPick).not.toHaveBeenCalled();
    expect(refused).toHaveBeenCalled();
    expect(fake.notify).toHaveBeenCalledWith("“usb” is outside your home folder; FluoroStats can open files and folders only inside it.");
  });

  it("says so when the engine does not answer, never cancelling without a word (r13 desktop N2)", async () => {
    vi.useFakeTimers();
    try {
      grantRoots.mockRejectedValue(new TypeError("Load failed"));
      fake.pickFolder.mockResolvedValueOnce("/Volumes/Lab drive");
      const onPick = vi.fn();
      const cancelled = picker({ kind: "folder", onPick });
      await act(async () => {
        await vi.runAllTimersAsync();
      });
      expect(grantRoots).toHaveBeenCalledTimes(2);
      expect(onPick).not.toHaveBeenCalled();
      expect(cancelled).toHaveBeenCalled();
      expect(fake.notify).toHaveBeenCalledWith("FluoroStats could not open “Lab drive”: its engine did not answer. Open it again.");
    } finally {
      grantRoots.mockReset();
      vi.useRealTimers();
    }
  });

  it("asks for a folder to put results in with a Choose button, and for one to open with the system's own (r13 desktop R17)", async () => {
    fake.pickFolder.mockResolvedValueOnce(null);
    picker({ kind: "folder", action: "Save in", onPick: vi.fn() });
    await settle();
    expect(fake.pickFolder).toHaveBeenLastCalledWith(expect.objectContaining({ prompt: "Choose" }));
    fake.pickFolder.mockResolvedValueOnce(null);
    picker({ kind: "folder", onPick: vi.fn() });
    await settle();
    expect(fake.pickFolder.mock.lastCall?.[0]).not.toHaveProperty("prompt");
  });

  it("cancels when the chooser fails", async () => {
    fake.pickFiles.mockRejectedValueOnce(new Error("no"));
    const cancelled = picker({ kind: "table", onPick: vi.fn() });
    await settle();
    expect(cancelled).toHaveBeenCalled();
  });
});

describe("saving in the desktop app", () => {
  it("saves a served file from a link, and says when it could not", async () => {
    fake.saveUrl.mockResolvedValueOnce("/home/me/t.csv").mockRejectedValueOnce(new Error("disk full"));
    render(<SaveLink href="/api/raw?path=t" filename="t.csv">Save</SaveLink>);
    // a button in the app, never an anchor its window could drag as a link (r1b L12); in a menu, a menu item
    const link = screen.getByRole("button", { name: "Save" });
    expect(link.tagName).toBe("BUTTON");
    expect(link.getAttribute("download")).toBeNull();
    expect(link.getAttribute("href")).toBeNull();
    fireEvent.click(link);
    await settle();
    expect(fake.saveUrl).toHaveBeenCalledWith("/api/raw?path=t", "t.csv");
    fireEvent.click(link);
    await settle();
    expect(fake.notify).toHaveBeenCalledWith("t.csv could not be saved: disk full", "error");
  });

  it("is a menu item when it sits in a menu, still a button", () => {
    render(<SaveLink role="menuitem" href="/x" filename="x.csv">Per condition…</SaveLink>);
    const item = screen.getByRole("menuitem", { name: "Per condition…" });
    expect(item.tagName).toBe("BUTTON");
  });

  it("stays a download link in a browser tab", () => {
    fake.desktop = false;
    try {
      render(<SaveLink href="/api/raw?path=t" filename="t.csv">Save</SaveLink>);
      const link = screen.getByText("Save");
      expect(link.tagName).toBe("A");
      expect(link.getAttribute("download")).toBe("t.csv");
      expect(link.getAttribute("href")).toBe("/api/raw?path=t");
    } finally {
      fake.desktop = true;
    }
  });

  it("leaves a link alone when its own click handler handled it", () => {
    render(<SaveLink href="/x" filename="x.csv" onClick={(e) => e.preventDefault()}>Own</SaveLink>);
    fireEvent.click(screen.getByText("Own"));
    expect(fake.saveUrl).not.toHaveBeenCalled();
  });

  it("confirms where a file was saved, with Show in Finder, for a moment", async () => {
    vi.useFakeTimers();
    render(<SavedNotice />);
    fake.saveFile.mockResolvedValueOnce("/home/me/figs/Fig 1.svg").mockResolvedValueOnce(null);
    await act(() => downloadBlob(new Blob(["x"]), "Fig 1.svg"));
    expect(screen.getByRole("status").textContent).toContain("Saved Fig 1.svg in figs");
    expect(screen.getByTitle("/home/me/figs/Fig 1.svg")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Show in Finder"));
    expect(fake.reveal).toHaveBeenCalledWith("/home/me/figs/Fig 1.svg");
    act(() => void vi.advanceTimersByTime(6000));
    expect(screen.getByRole("status").textContent).toBe("");
    await act(() => downloadBlob(new Blob(["x"]), "cancelled.svg")); // cancelled: nothing to confirm
    expect(screen.getByRole("status").textContent).toBe("");
    act(() => void window.dispatchEvent(new CustomEvent(SAVED_EVENT, { detail: "/a/b.csv" })));
    fireEvent.click(screen.getByLabelText("Dismiss"));
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("names a saved file and its folder as Finder does, whole however long (the notice wraps it)", () => {
    expect(savedName("/r/Structures per mm³.png")).toBe("Structures per mm³.png");
    expect(savedName("/r/.png")).toBe(".png");
    expect(savedFolder("/home/me/figures/Fig 1.png")).toBe("figures");
    const long = "Lab_Gel_Dextran_Series_rounded_structures_2026-12-09_all_tables.zip";
    expect(savedName(`/r/${long}`)).toBe(long);
    render(<SavedNotice />);
    act(() => void window.dispatchEvent(new CustomEvent(SAVED_EVENT, { detail: `/r/${long}` })));
    expect(screen.getByRole("status").textContent).toContain(`Saved ${long} in r`);
    // a long folder loses its middle at a word break (the one shared cut, lib/distinctNames)
    expect(savedFolder("/r/short/x.png")).toBe("short");
    expect(savedFolder(`/r/${"word ".repeat(12)}end/x.png`)).toMatch(/^word .*….* end$/);
  });
});
