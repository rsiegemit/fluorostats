// Counts and notes the sheet says in one voice (r35 fix pass): each missing file by its own folder, the run's noun in the
// split note, the picker's count equal to the fill's, a draft's count equal to the Experiment's header, a run's end in the page's word.

import type { Entry, Job, Listing } from "@/api/types";
import { endWord } from "@/features/jobs/JobToasts";
import { conditionsFromFolders, fillSummary, noteIn, summaryFill } from "./fill";
import { emptyDraft, reducer } from "./model";
import { mapProblems } from "./problems";
import { draftSummary } from "./savedDrafts";

const e = (dir: string, name: string, kind: Entry["kind"] = "volume"): Entry => ({ name, path: `${dir}/${name}`, kind, size: null, modified: 0, format: null, reader_missing: null });
const folder = (path: string, folders: string[], files: string[] = []): Listing => ({ path, parent: null, entries: [...folders.map((f) => e(path, f, "folder")), ...files.map((f) => e(path, f))] });

function drafted(paths: string[]) {
  const d = reducer(emptyDraft(), { type: "addCondition", name: "A" });
  return reducer(d, { type: "addStacks", id: d.conditions[0]!.id, paths });
}

describe("missing files of one condition", () => {
  it("each say the folder they were last seen in, never one folder for all (r35 synthetic N50)", () => {
    const d = drafted(["/x/Ctrl/c1.tif", "/x/Ctrl/c2.tif"]);
    const [p] = mapProblems(["group 'A': stack /x/Ctrl/c1.tif does not exist", "group 'A': stack /x/Ctrl/c2.tif does not exist", "group 'A': background /x/blanks/blank.tif does not exist"], d);
    expect(p!.text).toMatch(/^3 files are missing: c1 and c2 \(last seen in x › Ctrl\); blank \(last seen in x › blanks\)\. Remove them/);
  });
});

describe("a split note in the run's noun", () => {
  it("counts images for a run of images (r35 app-real F1)", () => {
    const names = ["2026-03-01", "2026-03-08"];
    const R = "/d/Imaging";
    const files = ["Ctrl_1.tif", "Ctrl_2.tif", "Drug_1.tif", "Drug_2.tif"];
    const filled = conditionsFromFolders(folder(R, names), names.map((n) => folder(`${R}/${n}`, [], files)));
    const note = noteIn(filled.notes.join("\n"), filled.draft, "image");
    expect(note).toContain("Ctrl (4 images) and Drug (4 images)");
    expect(note).toContain("move its images into it");
    expect(noteIn("another note", filled.draft, "image")).toBe("another note");
  });
});

describe("the picker's count for a folder of only blanks", () => {
  it("says no stacks, as the fill does (r35 real-data N3)", () => {
    const R = "/d/blanksonly";
    const root = folder(R, ["Blank"]);
    const subs = [folder(`${R}/Blank`, [], ["blank_1.tif", "blank_2.tif"])];
    expect(fillSummary(summaryFill(root, subs, false, false))).toBe("1 condition, 0 stacks");
    expect(fillSummary(summaryFill(root, subs, false, true))).toBe("1 condition, 0 stacks");
  });
});

describe("a saved draft's count", () => {
  it("leaves out the files that cannot be read, as the Experiment's header does (r35 real-data D-1)", () => {
    const d = drafted(["/x/a.tif", "/x/b.tif", "/x/c.tif"]);
    expect(draftSummary(d, "stack")).toBe("1 condition, 3 stacks");
    expect(draftSummary(d, "stack", new Set(["/x/b.tif", "/x/c.tif"]))).toBe("1 condition, 1 stack");
  });
});

describe("how a run that wrote its tables for some files ends", () => {
  it("says incomplete, the page's word, not failed (r35 app-real F3)", () => {
    const partial = { status: "failed", error: "1 of 14 file(s) could not be measured (failures.csv)", record: "run_config.json" } as unknown as Job;
    expect(endWord(partial)).toBe("incomplete");
    expect(endWord({ ...partial, record: null } as unknown as Job)).toBe("failed");
  });
});
