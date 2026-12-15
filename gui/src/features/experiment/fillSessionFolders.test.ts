// Folders that are dates or batches, each holding the same file names (r29 N34): the fill says what the names read as.
import type { Entry, Listing } from "@/api/types";
import { conditionsFromFolders } from "./fill";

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
    expect(notesOf(["2026-03-01", "2026-03-08"], ["a1.tif", "b7.tif", "c3.tif"])).not.toContain("read as dates");
  });
});
