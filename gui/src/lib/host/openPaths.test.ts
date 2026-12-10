import { describe, expect, it, vi } from "vitest";
import type { Entry, FileFormat, Listing } from "@/api/types";
import { chooseTarget, firstStackOf, refusal, rootsFor, stackExtensions, targetOf } from "./openPaths";
import { chooserFor } from "./NativePicker";

const entry = (path: string, kind: Entry["kind"]): Entry => ({ name: path.split("/").pop()!, path, kind, size: null, modified: 0, format: null, reader_missing: null });
const listing = (entries: Entry[]): Listing => ({ path: "/home/me/data", parent: "/home/me", entries });

describe("targetOf", () => {
  const roots = ["/home/me"];
  const list = vi.fn(async () =>
    listing([entry("/home/me/data/a.oib", "volume"), entry("/home/me/data/p.png", "image"), entry("/home/me/data/Gels", "folder"), entry("/home/me/data/run", "run"), entry("/home/me/data/n.pdf", "other")]),
  );

  it("names what the engine lists at the path", async () => {
    expect(await targetOf("/home/me/data/a.oib", roots, list)).toEqual({ kind: "stack", path: "/home/me/data/a.oib" });
    expect((await targetOf("/home/me/data/p.png", roots, list)).kind).toBe("stack");
    expect((await targetOf("/home/me/data/Gels", roots, list)).kind).toBe("folder");
    expect((await targetOf("/home/me/data/run", roots, list)).kind).toBe("run");
    expect((await targetOf("/home/me/data/n.pdf", roots, list)).kind).toBe("unreadable");
    expect((await targetOf("/home/me/data/gone", roots, list)).kind).toBe("unreadable");
    expect(list).toHaveBeenCalledWith("/home/me/data");
  });

  it("refuses paths outside the readable folders without asking the engine, and folders it cannot list", async () => {
    const refused = vi.fn();
    expect((await targetOf("/Volumes/usb/a.oib", roots, refused)).kind).toBe("outside");
    expect(refused).not.toHaveBeenCalled();
    expect((await targetOf("/home/me/locked/a.oib", roots, async () => Promise.reject(new Error("403")))).kind).toBe("unreadable");
  });
});

describe("chooseTarget", () => {
  it("prefers a stack, then a run, then a folder, else the first refusal", () => {
    const folder = { kind: "folder", path: "/f" } as const;
    const run = { kind: "run", path: "/r" } as const;
    const stack = { kind: "stack", path: "/s" } as const;
    const outside = { kind: "outside", path: "/o" } as const;
    expect(chooseTarget([folder, run, stack])).toBe(stack);
    expect(chooseTarget([folder, run])).toBe(run);
    expect(chooseTarget([outside, folder])).toBe(folder);
    expect(chooseTarget([outside])).toBe(outside);
    expect(chooseTarget([])).toBeNull();
  });
});

describe("refusal", () => {
  it("says why a path cannot be opened, in the app's words", () => {
    expect(refusal({ kind: "outside", path: "/Volumes/usb/saved" }, ["/Users/me"])).toBe("‘saved’ is outside your home folder; FluoroStats can open files and folders only inside it.");
    expect(refusal({ kind: "outside", path: "/x/a.oib" }, ["/Users/me", "/data"])).toBe("‘a.oib’ is outside your home folder and ‘data’; FluoroStats can open files and folders only inside those.");
    expect(refusal({ kind: "outside", path: "/x/a.oib" }, ["/home/me/"])).toContain("outside your home folder;");
    expect(refusal({ kind: "outside", path: "D:\\a.oib" }, ["C:\\Users\\me"])).toContain("outside your home folder;");
    expect(refusal({ kind: "outside", path: "/x/a.oib" }, ["/srv/lab", "/data", "/scratch"])).toContain("outside ‘lab’, ‘data’ and ‘scratch’;");
    expect(refusal({ kind: "unreadable", path: "/Users/me/n.pdf" }, ["/Users/me"])).toBe("n.pdf is not a stack or a folder FluoroStats can open.");
    expect(refusal({ kind: "stack", path: "/Users/me/a.oib" }, ["/Users/me"])).toBeNull();
  });
});

describe("firstStackOf", () => {
  const lists: Record<string, Entry[]> = {
    "/d": [entry("/d/ALMA 1%", "folder"), entry("/d/GelMA", "folder"), entry("/d/notes.pdf", "other")],
    "/d/ALMA 1%": [entry("/d/ALMA 1%/blank.tif", "volume"), entry("/d/ALMA 1%/s10.tif", "volume"), entry("/d/ALMA 1%/s2.tif", "volume")],
    "/c": [entry("/c/blank.tif", "volume")],
    "/e": [entry("/e/notes.pdf", "other")],
  };
  const list = async (folder: string) => listing(lists[folder] ?? []);

  it("opens a dataset at its first condition's first stack, passing over the blank", async () => {
    expect(await firstStackOf("/d", list)).toBe("/d/ALMA 1%/s2.tif");
    expect(await firstStackOf("/d/ALMA 1%", list)).toBe("/d/ALMA 1%/s2.tif");
  });

  it("takes a blank when it is all there is, and nothing from a folder without stacks", async () => {
    expect(await firstStackOf("/c", list)).toBe("/c/blank.tif");
    expect(await firstStackOf("/e", list)).toBeNull();
  });
});

describe("the system's choosers", () => {
  const formats = [
    { name: "TIFF", extensions: [".tif", ".tiff", ".ome.tif"] },
    { name: "OIB", extensions: [".oib"] },
    { name: "CZI", extensions: [".czi"], reader_missing: true },
  ] as FileFormat[];

  it("offer every readable stack format by its one extension", () => {
    expect(stackExtensions(formats)).toEqual(["tif", "tiff", "oib"]);
  });

  it("ask for what each picker wants", () => {
    expect(chooserFor("folder", formats)).toEqual({ folder: true });
    expect(chooserFor("run", formats)).toEqual({ folder: true });
    expect(chooserFor("table", formats)).toEqual({ folder: false, filter: { name: "Tables", extensions: ["csv"] }, multiple: false });
    expect(chooserFor("stacks", formats)).toEqual({ folder: false, filter: { name: "Stacks", extensions: ["tif", "tiff", "oib"] }, multiple: true });
    expect(chooserFor("stack", formats)).toMatchObject({ multiple: false });
    expect(chooserFor("file", formats)).toMatchObject({ multiple: false });
  });
});

describe("folders chosen in the app", () => {
  it("become readable before they are opened: the desktop app asks the engine, a browser keeps its roots", async () => {
    const grant = vi.fn(async () => ({ roots: ["/Users/me", "/Volumes/Lab"], workdir: "/w", start: "/Users/me" }));
    expect(await rootsFor(["/Volumes/Lab/a.oib"], true, ["/Users/me"], grant)).toEqual(["/Users/me", "/Volumes/Lab"]);
    expect(grant).toHaveBeenCalledWith(["/Volumes/Lab/a.oib"]);
    grant.mockClear();
    expect(await rootsFor(["/Volumes/Lab/a.oib"], false, ["/Users/me"], grant)).toEqual(["/Users/me"]);
    expect(grant).not.toHaveBeenCalled();
    // a chosen path the engine refuses (a whole disk) stays outside, and is said so as before
    expect(await rootsFor(["/"], true, ["/Users/me"], async () => Promise.reject(new Error("400")))).toEqual(["/Users/me"]);
  });
});
