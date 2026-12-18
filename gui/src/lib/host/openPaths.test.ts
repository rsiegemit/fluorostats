import { describe, expect, it, vi } from "vitest";
import type { Entry, FileFormat, Imaging, Listing, StackHeader } from "@/api/types";
import { ApiError } from "@/api/client";
import { chooseTarget, deniedHelp, firstStackOf, GrantUnanswered, refusal, rootsFor, stackExtensions, targetOf } from "./openPaths";
import { chooserFor } from "./NativePicker";

const entry = (path: string, kind: Entry["kind"]): Entry => ({ name: path.split("/").pop()!, path, kind, size: null, modified: 0, format: null, reader_missing: null });
const listing = (entries: Entry[]): Listing => ({ path: "/home/me/data", parent: "/home/me", entries });

describe("targetOf", () => {
  const roots = ["/home/me"];
  const list = vi.fn(async () =>
    listing([entry("/home/me/data/a.oib", "volume"), entry("/home/me/data/p.png", "image"), entry("/home/me/data/Gels", "folder"), entry("/home/me/data/run", "run"), entry("/home/me/data/run_config.json", "run"), entry("/home/me/data/n.pdf", "other")]),
  );

  it("names what the engine lists at the path", async () => {
    expect(await targetOf("/home/me/data/a.oib", roots, list)).toEqual({ kind: "stack", path: "/home/me/data/a.oib" });
    expect((await targetOf("/home/me/data/p.png", roots, list)).kind).toBe("stack");
    expect((await targetOf("/home/me/data/Gels", roots, list)).kind).toBe("folder");
    expect((await targetOf("/home/me/data/run", roots, list)).kind).toBe("run");
    // a run's record opens its run's folder (a statistics run's too: never an experiment)
    expect(await targetOf("/home/me/data/run_config.json", roots, list)).toEqual({ kind: "run", path: "/home/me/data" });
    expect((await targetOf("/home/me/data/n.pdf", roots, list)).kind).toBe("unsupported");
    expect((await targetOf("/home/me/data/gone", roots, list)).kind).toBe("unreadable");
    expect(list).toHaveBeenCalledWith("/home/me/data");
  });

  it("refuses paths outside the readable folders without asking the engine, and folders it cannot list", async () => {
    const refused = vi.fn();
    expect((await targetOf("/Volumes/usb/a.oib", roots, refused)).kind).toBe("outside");
    expect(refused).not.toHaveBeenCalled();
    expect((await targetOf("/home/me/locked/a.oib", roots, async () => Promise.reject(new ApiError(403, "could not be read")))).kind).toBe("unreadable");
  });

  it("tells a folder the system refused (macOS privacy settings) from one that cannot be read", async () => {
    const denied = async () => Promise.reject(new ApiError(403, "could not be read", [], "permission"));
    expect(await targetOf("/home/me/Downloads/Gels", roots, denied)).toEqual({ kind: "denied", path: "/home/me/Downloads/Gels" });
    const other = async () => Promise.reject(new ApiError(403, "only the desktop app opens folders outside its roots"));
    expect((await targetOf("/home/me/Downloads/Gels", roots, other)).kind).toBe("unreadable");
  });

  it("opens a granted folder whose own folder may not be read by its own listing", async () => {
    const granted = ["/home/me", "/Volumes/usb/Gels", "/srv/runs/r1", "/srv/kx/Stack 1"];
    const own = vi.fn(async (folder: string) => ({ ...listing([]), path: folder, kind: folder.endsWith("r1") ? ("run" as const) : folder.endsWith("1") ? ("volume" as const) : ("folder" as const) }));
    expect(await targetOf("/Volumes/usb/Gels", granted, own)).toEqual({ kind: "folder", path: "/Volumes/usb/Gels" });
    expect(own).toHaveBeenCalledWith("/Volumes/usb/Gels");
    expect(own).not.toHaveBeenCalledWith("/Volumes/usb");
    expect((await targetOf("/srv/runs/r1", granted, own)).kind).toBe("run");
    expect((await targetOf("/srv/kx/Stack 1", granted, own)).kind).toBe("stack");
  });

  it("opens a chosen folder by its own listing when the system refuses its parent", async () => {
    const own = async (folder: string) => (folder === "/home/me/Downloads" ? Promise.reject(new ApiError(403, "no", [], "permission")) : { ...listing([]), path: folder });
    expect(await targetOf("/home/me/Downloads/Gels", ["/home/me"], own)).toEqual({ kind: "folder", path: "/home/me/Downloads/Gels" });
  });
});

describe("deniedHelp", () => {
  it("names the Mac's Files and Folders item to turn on, and opens its pane", () => {
    const downloads = deniedHelp("/Users/me/Downloads/Gel dextran", "mac", true);
    expect(downloads.title).toBe("Allow FluoroStats to read Downloads");
    expect(downloads.message).toBe(
      "macOS hasn't let FluoroStats read your Downloads folder. In System Settings › Privacy & Security › Files and Folders, turn on Downloads Folder under FluoroStats, then open “Gel dextran” again.",
    );
    expect(downloads.settings).toBe("x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders");
    expect(deniedHelp("/Users/me/Desktop", "mac", true).message).toContain("turn on Desktop Folder under FluoroStats");
    expect(deniedHelp("/Volumes/Lab/Gels", "mac", true).message).toContain("turn on Removable Volumes (Network Volumes for a shared drive) under FluoroStats");
  });

  it("sends any other folder to Full Disk Access", () => {
    const other = deniedHelp("/Users/me/Library/Gels", "mac", true);
    expect(other.message).toBe("macOS hasn't let FluoroStats read “Gels”. In System Settings › Privacy & Security › Full Disk Access, turn on FluoroStats, then open “Gels” again.");
    expect(other.settings).toBe("x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles");
  });

  it("has no pane to open in a browser or off a Mac", () => {
    expect(deniedHelp("/Users/me/Downloads/Gels", "mac", false)).toMatchObject({ settings: null });
    expect(deniedHelp("/Users/me/Downloads/Gels", "mac", false).message).toContain("allow the app you started FluoroStats from");
    expect(deniedHelp("C:/Users/me/Gels", "windows", true)).toEqual({
      title: "Allow FluoroStats to read Gels",
      message: "The system did not let FluoroStats read “Gels”. Check that your account may open it, then open it again.",
      settings: null,
    });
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
    expect(refusal({ kind: "outside", path: "/Volumes/usb/saved" }, ["/Users/me"])).toBe("“saved” is outside your home folder; FluoroStats can open files and folders only inside it.");
    expect(refusal({ kind: "outside", path: "/x/a.oib" }, ["/Users/me", "/data"])).toBe("“a.oib” is outside your home folder and “data”; FluoroStats can open files and folders only inside those.");
    expect(refusal({ kind: "outside", path: "/x/a.oib" }, ["/home/me/"])).toContain("outside your home folder;");
    expect(refusal({ kind: "outside", path: "D:\\a.oib" }, ["C:\\Users\\me"])).toContain("outside your home folder;");
    expect(refusal({ kind: "outside", path: "/x/a.oib" }, ["/srv/lab", "/data", "/scratch"])).toContain("outside “lab”, “data” and “scratch”;");
    expect(refusal({ kind: "unsupported", path: "/Users/me/n.pdf" }, ["/Users/me"])).toBe("n.pdf is not a stack or a folder FluoroStats can open.");
    expect(refusal({ kind: "unreadable", path: "/Users/me/gone" }, ["/Users/me"])).toBe("“gone” could not be read. Check that it is still there, then open it again.");
    expect(refusal({ kind: "denied", path: "/Users/me/Downloads/Gels" }, ["/Users/me"])).toContain("Gels");
    expect(refusal({ kind: "stack", path: "/Users/me/a.oib" }, ["/Users/me"])).toBeNull();
  });
});

describe("firstStackOf", () => {
  const lists: Record<string, Entry[]> = {
    "/d": [entry("/d/Agar 1%", "folder"), entry("/d/Glass", "folder"), entry("/d/notes.pdf", "other")],
    "/d/Agar 1%": [entry("/d/Agar 1%/blank.tif", "volume"), entry("/d/Agar 1%/s10.tif", "volume"), entry("/d/Agar 1%/s2.tif", "volume")],
    "/c": [entry("/c/blank.tif", "volume")],
    "/e": [entry("/e/notes.pdf", "other")],
  };
  const list = async (folder: string) => listing(lists[folder] ?? []);
  const noHeaders = async () => [];

  it("opens a dataset at its first condition's first stack, passing over the blank", async () => {
    expect(await firstStackOf("/d", list, noHeaders)).toBe("/d/Agar 1%/s2.tif");
    expect(await firstStackOf("/d/Agar 1%", list, noHeaders)).toBe("/d/Agar 1%/s2.tif");
  });

  it("takes a blank when it is all there is, and nothing from a folder without stacks", async () => {
    expect(await firstStackOf("/c", list, noHeaders)).toBe("/c/blank.tif");
    expect(await firstStackOf("/e", list, noHeaders)).toBeNull();
  });

  it("opens past a folder of blanks to the first condition holding samples, so the analysis never follows the folders' names (r35 real-data D2)", async () => {
    const folders: Record<string, Entry[]> = {
      "/b": [entry("/b/blanks", "folder"), entry("/b/Gel A", "folder")],
      "/b/blanks": [entry("/b/blanks/blank 1.tif", "volume"), entry("/b/blanks/blank 2.tif", "volume")],
      "/b/Gel A": [entry("/b/Gel A/s1.tif", "volume")],
      "/o": [entry("/o/blanks", "folder")],
      "/o/blanks": [entry("/o/blanks/blank 1.tif", "volume")],
    };
    const among = async (f: string) => listing(folders[f] ?? []);
    expect(await firstStackOf("/b", among, noHeaders)).toBe("/b/Gel A/s1.tif");
    expect(await firstStackOf("/o", among, noHeaders)).toBe("/o/blanks/blank 1.tif");
  });

  it("passes over a stack imaged with other dyes than its neighbours: opened first, its preview would fail where theirs do not", async () => {
    const stacks = ["/o/add.oib", "/o/new 5.oib", "/o/new 6.oib", "/o/new 7.oib"].map((p) => entry(p, "volume"));
    const headers = async (paths: string[]): Promise<StackHeader[]> =>
      paths.map((path) => ({ path, state: "read", reason: "", imaging: { channels: path.endsWith("/add.oib") ? ["Alexa Fluor 488", "Alexa Fluor 568"] : ["Alexa Fluor 488", "PI"] } as Imaging }));
    const skipped: string[] = [];
    expect(await firstStackOf("/o", async () => listing(stacks), headers, (e) => skipped.push(e.name))).toBe("/o/new 5.oib");
    // the stack passed over is named, so the window can say why the dataset did not open on it (r37 desktop-window O2)
    expect(skipped).toEqual(["add.oib"]);
    // a tie, or headers that cannot be read, leaves the first by name
    expect(await firstStackOf("/o", async () => listing(stacks.slice(0, 2)), headers, (e) => skipped.push(e.name))).toBe("/o/add.oib");
    expect(skipped).toEqual(["add.oib"]);
    expect(await firstStackOf("/o", async () => listing(stacks), () => Promise.reject(new Error("no answer")))).toBe("/o/add.oib");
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
    const refuse = vi.fn(async () => Promise.reject(new ApiError(400, "/ is a whole disk")));
    expect(await rootsFor(["/"], true, ["/Users/me"], refuse, 0)).toEqual(["/Users/me"]);
    expect(refuse).toHaveBeenCalledTimes(1);
  });

  it("ask an engine that did not answer once more, then say so rather than call the choice outside (r13 desktop N2)", async () => {
    // the first request after a restart fails before the window settles; the second is answered
    const granted = { roots: ["/Users/me", "/Volumes/Lab"], workdir: "/w", start: "/Users/me" };
    const settling = vi.fn().mockRejectedValueOnce(new TypeError("Load failed")).mockResolvedValueOnce(granted);
    expect(await rootsFor(["/Volumes/Lab"], true, ["/Users/me"], settling, 0)).toEqual(granted.roots);
    expect(settling).toHaveBeenCalledTimes(2);
    const silent = vi.fn(async () => Promise.reject(new ApiError(401, "Unauthorized")));
    const unanswered = rootsFor(["/Volumes/Lab"], true, ["/Users/me"], silent, 0);
    await expect(unanswered).rejects.toBeInstanceOf(GrantUnanswered);
    await expect(unanswered).rejects.toThrow("FluoroStats could not open “Lab”: its engine did not answer. Open it again.");
    expect(silent).toHaveBeenCalledTimes(2);
  });
});
