// Folders that are dates or batches, each holding the same file names (r29 N34): the fill says what the names read as.
import type { Entry, Listing } from "@/api/types";
import { conditionsFromFolders, noteHolds, splitByFileName } from "./fill";
import { folderGroups } from "./manifest";
import { reducer } from "./model";

const e = (dir: string, name: string, kind: Entry["kind"] = "volume"): Entry => ({ name, path: `${dir}/${name}`, kind, size: null, modified: 0, format: null, reader_missing: null });
const folder = (path: string, folders: string[], files: string[] = []): Listing => ({ path, parent: null, entries: [...folders.map((f) => e(path, f, "folder")), ...files.map((f) => e(path, f))] });

/** `names` as folders of one data folder, each holding the same `files`. */
function sessions(names: string[], files: string[]) {
  const R = "/d/Imaging";
  return { root: folder(R, names), subs: names.map((n) => folder(`${R}/${n}`, [], files)) };
}
const notesOf = (names: string[], files: string[]) => {
  const { root, subs } = sessions(names, files);
  return conditionsFromFolders(root, subs).notes.join("\n");
};

describe("session folders holding every condition's files", () => {
  it("are said to be when, not what was done, with what the file names read as", () => {
    // `2026-03-01/Ctrl_1 … Drug_2` made two conditions named by date, the file names ignored, no word of it
    const { root, subs } = sessions(["2026-03-01", "2026-03-08"], ["Ctrl_1.tif", "Ctrl_2.tif", "Drug_1.tif", "Drug_2.tif"]);
    const filled = conditionsFromFolders(root, subs);
    expect(filled.draft.conditions.map((c) => c.name)).toEqual(["2026-03-01", "2026-03-08"]);
    const note = filled.notes.join("\n");
    expect(note).toContain("“2026-03-01” and “2026-03-08” read as dates or batches");
    expect(note).toContain("Ctrl (4 stacks) and Drug (4 stacks)");
  });

  it("are said nothing of when they name what was done, or the file names split into no conditions", () => {
    expect(notesOf(["Ctrl", "Drug"], ["WT_1.tif", "WT_2.tif", "KO_1.tif", "KO_2.tif"])).not.toContain("read as dates");
    expect(notesOf(["2026-03-01", "2026-03-08"], ["WT_1.tif", "WT_2.tif", "WT_3.tif"])).not.toContain("read as dates");
  });

  // r33 real-data N3: a folder of one 4h and one 72 h stack, per plate, got no note and no split
  it("are said to be, and split by file name, when each folder holds one stack of each name", () => {
    const { root, subs } = sessions(["Plate A", "Plate B"], ["4h_1.tif", "72 h (1).tif"]);
    const filled = conditionsFromFolders(root, subs);
    expect(filled.notes.join("\n")).toContain("4h (2 stacks) and 72 h (2 stacks)");
    expect(splitByFileName(filled.draft)!.conditions.map((c) => [c.name, c.stacks.length])).toEqual([["4h", 2], ["72 h", 2]]);
    // a stack of one name only, or names that are all one condition, offer nothing
    expect(notesOf(["Plate A", "Plate B"], ["4h_1.tif", "4h_2.tif"])).not.toContain("read as dates");
  });

  // owner decision after r41 NL-E: wells of several rows were pooled by row letter (as v0.10.2 did); each is its own condition
  it("say plate wells are each a condition of their own, and how to group a row or column", () => {
    const { root, subs } = sessions(["batch 1", "batch 2"], ["A1.tif", "A2.tif", "B1.tif"]);
    const filled = conditionsFromFolders(root, subs);
    expect(filled.notes.join("\n")).toContain("A1 (2 stacks), A2 (2 stacks) and B1 (2 stacks) (each plate well a condition of its own; if a row or column of the plate is one condition, put its wells into one condition after the split).");
    expect(splitByFileName(filled.draft)!.conditions.map((c) => [c.name, c.stacks.length])).toEqual([["A1", 2], ["A2", 2], ["B1", 2]]);
  });
});

describe("Split by file name (r29 real-data N34)", () => {
  const files = ["Ctrl_1.tif", "Ctrl_2.tif", "Drug_1.tif", "Drug_2.tif"];
  const filled = (names = ["2026-03-01", "2026-03-08"], held = files) => {
    const { root, subs } = sessions(names, held);
    return conditionsFromFolders(root, subs);
  };

  it("makes a condition of each name, keeps every stack, and records the conditions as named by file name", () => {
    const { draft, notes } = filled();
    const split = splitByFileName(draft)!;
    expect(split.conditions.map((c) => c.name)).toEqual(["Ctrl", "Drug"]);
    expect(split.conditions.map((c) => c.stacks.length)).toEqual([4, 4]);
    expect(split.conditions.flatMap((c) => c.stacks.map((st) => st.id)).sort()).toEqual(draft.conditions.flatMap((c) => c.stacks.map((st) => st.id)).sort());
    expect(split.namedBy).toBe("filename");
    // the groups the run is sent with say so, as --condition-from filename does
    expect(folderGroups(split, ["#000000", "#111111"]).map((g) => g.named_by)).toEqual(["filename", "filename"]);
    expect(folderGroups(draft, ["#000000", "#111111"]).map((g) => g.named_by)).toEqual([undefined, undefined]);
    // the note that offered it is no longer true of the new conditions
    expect(notes.some((n) => noteHolds(n, draft))).toBe(true);
    expect(notes.some((n) => noteHolds(n, split))).toBe(false);
  });

  it("is not offered when the folders name what was done", () => {
    expect(splitByFileName(filled(["Ctrl", "Drug"], ["WT_1.tif", "WT_2.tif", "KO_1.tif", "KO_2.tif"]).draft)).toBeNull();
  });

  it("makes a condition of a name that every folder holds once, beside those it holds twice", () => {
    expect(splitByFileName(filled(undefined, [...files, "odd.tif"]).draft)!.conditions.map((c) => [c.name, c.stacks.length])).toEqual([["Ctrl", 4], ["Drug", 4], ["odd", 2]]);
  });

  it("labels same-named stacks of different folders apart, each with its folder, so no label repeats in a condition (r31 real-data G-1)", () => {
    // `2026-03-01/Ctrl_1` and `2026-03-08/Ctrl_1` meet in the condition Ctrl: both read "Ctrl_1", and Run was blocked
    const split = splitByFileName(filled().draft)!;
    const labels = folderGroups(split, ["#000000", "#111111"]).map((g) => g.stacks.map((st) => st.label));
    expect(labels[0]).toEqual(["2026-03-01 Ctrl_1", "2026-03-01 Ctrl_2", "2026-03-08 Ctrl_1", "2026-03-08 Ctrl_2"]);
    expect(labels.every((own) => new Set(own).size === own.length)).toBe(true);
    // the same label before the split: each stack keeps what it was called
    const before = folderGroups(filled().draft, ["#000000", "#111111"]).flatMap((g) => g.stacks.map((st) => st.label));
    expect(labels.flat().sort()).toEqual([...before].sort());
  });

  it("leaves labels alone when no two stacks of a condition share a name", () => {
    const R = "/d/Imaging";
    const days = ["2026-03-01", "2026-03-08"];
    const subs = [folder(`${R}/${days[0]}`, [], files), folder(`${R}/${days[1]}`, [], ["Ctrl_3.tif", "Ctrl_4.tif", "Drug_3.tif", "Drug_4.tif"])];
    const split = splitByFileName(conditionsFromFolders(folder(R, days), subs).draft)!;
    expect(split.conditions.flatMap((c) => c.stacks.map((st) => st.label))).toEqual(Array(8).fill(null));
  });

  it("stops saying so once a condition is edited", () => {
    const split = splitByFileName(filled().draft)!;
    expect(reducer(split, { type: "renameCondition", id: split.conditions[0]!.id, name: "Vehicle" }).namedBy).toBeUndefined();
    expect(reducer(split, { type: "load", draft: split }).namedBy).toBe("filename");
  });
});

// Regression (r33 synthetic N45): one stray file left its whole folder out of the note's count ("KO (2 stacks)" for 4)
describe("session folders with a file whose name is no condition", () => {
  const R = "/d/Imaging";
  const named = ["WT_1.tif", "WT_2.tif", "KO_1.tif", "KO_2.tif"];
  const stray = () => conditionsFromFolders(folder(R, ["2026-03-01", "2026-03-08"]), [folder(`${R}/2026-03-01`, [], named), folder(`${R}/2026-03-08`, [], [...named, "IMG_0007.tif"])]);
  it("counts every stack the names read as a condition, and names the stray", () => {
    const note = stray().notes.join("\n");
    expect(note).toContain("KO (4 stacks) and WT (4 stacks)");
    expect(note).toContain("“IMG_0007” names no condition.");
  });
  it("offers no split, which would leave the stray without a condition", () => expect(splitByFileName(stray().draft)).toBeNull());
});
