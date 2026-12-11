import { describe, expect, it } from "vitest";
import { openedDataset } from "./StartPanel";
import { draftToOffer } from "./savedDrafts";
import { fillStart, libraryFolder, libraryRoots, usableDataset } from "./openDataset";

describe("where Fill from a folder… opens", () => {
  it("at the dataset open now, never the previous experiment's; else that one, else the first root", () => {
    expect(fillStart("/srv/Cells", "/srv/Time course", "/srv")).toBe("/srv/Cells");
    // a dataset served as the root itself
    expect(fillStart("/srv/Cells", null, "/srv/Cells")).toBe("/srv/Cells");
    expect(fillStart(null, "/srv/Time course", "/srv")).toBe("/srv/Time course");
    expect(fillStart(null, null, "/srv")).toBe("/srv");
  });
});

describe("a place that holds datasets, never one", () => {
  it("is a library root, a home folder or a folder directly in it, on any system", () => {
    for (const p of ["/Users/me", "/Users/me/Downloads", "/Users/me/Documents/", "/home/ana/Escritorio", "C:\\Users\\me\\Desktop", "/srv/data"])
      expect([p, libraryFolder(p, ["/srv/data"])]).toEqual([p, true]);
    for (const p of ["/Users/me/Downloads/Live Dead", "/home/ana/datos/Gel A", "D:\\scans\\day 1", "/srv/data/set"])
      expect([p, libraryFolder(p, ["/srv/data"])]).toEqual([p, false]);
    // a dataset kept directly in the home folder is one: only the system's own places there hold datasets
    for (const p of ["/Users/me/Gel study", "/home/ana/Proyecto", "C:\\Users\\me\\Scans 2026"]) expect([p, libraryFolder(p, [])]).toEqual([p, false]);
    for (const p of ["/Users/me/Pictures", "/home/ana/Descargas", "/home/jo/Téléchargements", "C:\\Users\\me\\OneDrive"]) expect([p, libraryFolder(p, [])]).toEqual([p, true]);
    expect(usableDataset("/Users/me/Downloads", [])).toBeNull();
    expect(usableDataset("/Users/me/Downloads/Set", [])).toBe("/Users/me/Downloads/Set");
    expect(usableDataset(null, [])).toBeNull();
  });

  it("is never a folder the user opened as a dataset, though it is a root (granted in the desktop app)", () => {
    const roots = { roots: ["/Users/me", "/Volumes/lab/conditions_12"], granted: ["/Volumes/lab/conditions_12/"], workdir: "/w" };
    expect(libraryRoots(roots)).toEqual(["/Users/me"]);
    expect(usableDataset("/Volumes/lab/conditions_12", libraryRoots(roots))).toBe("/Volumes/lab/conditions_12");
    expect(openedDataset("/Volumes/lab/conditions_12", "/Volumes/lab/conditions_12/A", libraryRoots(roots))).toBe("/Volumes/lab/conditions_12");
    expect(usableDataset("/Users/me", libraryRoots(roots))).toBeNull();
    expect(libraryRoots(undefined)).toEqual([]);
    expect(libraryRoots({ roots: ["/srv/data"], workdir: "/w" })).toEqual(["/srv/data"]);
  });

  it("is never the root that is the dataset open now (a browser launched on the dataset): it is filled and its draft offered", () => {
    const roots = { roots: ["/srv/Injection"], workdir: "/w" };
    const lib = libraryRoots(roots, "/srv/Injection/");
    expect(lib).toEqual([]);
    expect(usableDataset("/srv/Injection", lib)).toBe("/srv/Injection");
    const saved = {
      "/srv/Injection": { savedAt: 1, kept: { draft: { conditions: [], folder: null, control: null } } },
      "/srv/Other": { savedAt: 2, kept: { draft: { conditions: [], folder: null, control: null } } },
    };
    // its own draft, never a newer one of another dataset
    expect(draftToOffer(saved, usableDataset("/srv/Injection", lib), (f) => libraryFolder(f, lib))?.folder).toBe("/srv/Injection");
    // with the root a library, as before, its own draft is never offered
    expect(draftToOffer(saved, usableDataset("/srv/Injection", ["/srv/Injection"]), (f) => libraryFolder(f, ["/srv/Injection"]))?.folder).toBe("/srv/Other");
  });
});

describe("the dataset open in the window, offered as the whole experiment", () => {
  it("holds the stack's folder a few levels down, and is never a library root", () => {
    expect(openedDataset("/d/Set", "/d/Set/rep 1/Drug X", ["/d"])).toBe("/d/Set");
    expect(openedDataset("/d/Set/", "/d/Set/A", [])).toBe("/d/Set/");
    expect(openedDataset("/d", "/d/Set/A", ["/d"])).toBeNull();
    expect(openedDataset("/d/Set", "/d/Set", [])).toBeNull();
    expect(openedDataset("/d/Set", "/d/Other/A", [])).toBeNull();
    expect(openedDataset("/d/Set", "/d/Set/a/b/c/d", [])).toBeNull();
    expect(openedDataset(null, "/d/Set/A", [])).toBeNull();
    expect(openedDataset("/d/Set", null, [])).toBeNull();
  });
});
