import { describe, expect, it } from "vitest";
import type { Entry, Listing } from "@/api/types";
import { CONTROL_SERIES } from "@/lib/color";
import { conditionsFromFolders, controlQuestion, fillSummary, isControlName, labelsNote, noteHolds, PICTURE_WHY } from "./fill";
import { withPictures } from "./fillFromFolder";
import { suggestExtras } from "@/lib/sampleNames";

const ROOT = "/data/Dextran";
const e = (dir: string, name: string, kind: Entry["kind"] = "volume"): Entry => ({
  name,
  path: `${dir}/${name}`,
  kind,
  size: null,
  modified: 0,
  format: null,
  reader_missing: null,
});
const listing = (path: string, names: string[], kind: Entry["kind"] = "volume"): Listing => ({
  path,
  parent: null,
  entries: names.map((n) => e(path, n, kind)),
});
const names = (paths: { path: string }[]) => paths.map((s) => s.path.split("/").pop());

// The real collaborator layout: four conditions, a blank each, extra fields in two.
const folders = ["Gelatin", "Alginate 0.5%", "Alginate 1%", "Alginate 1.5%"];
const root: Listing = { path: ROOT, parent: "/data", entries: folders.map((f) => e(ROOT, f, "folder")) };
const subs = [
  listing(`${ROOT}/Gelatin`, ["control.oib", "dextran 1.oib", "dextran 2.oib", "dextran 3.oib"]),
  listing(`${ROOT}/Alginate 0.5%`, ["dextran 3.oib", "dextran 1.oib", "control.oib", "dextran 2.oib"]),
  listing(`${ROOT}/Alginate 1%`, ["control.oib", "dextran 1.oib", "dextran 2.oib", "dextran 3 better.oib", "dextran 3.oib"]),
  listing(`${ROOT}/Alginate 1.5%`, ["control.oib", "dextran 1.oib", "dextran 1_2.oib", "dextran 2.oib", "dextran 2_2.oib", "dextran 3.oib"]),
];

describe("suggestExtras", () => {
  it("suggests underscore repeats, numbered fields and second images of a sample", () => {
    const s = suggestExtras(["dextran 1", "dextran 1_2", "dextran 3", "dextran 3 better", "sample field 2", "sample field 1", "x_1"]);
    expect(s.get("dextran 1_2")).toBe("second field of dextran 1?");
    // "better" names the keeper: its plain sibling is the extra field
    expect(s.get("dextran 3")).toBe("an earlier image of dextran 3 better?");
    expect(s.has("dextran 3 better")).toBe(false);
    expect(s.get("sample field 2")).toMatch(/field 2/);
    expect(s.has("sample field 1")).toBe(false);
    expect(s.has("x_1")).toBe(false);
    expect(s.has("dextran 1")).toBe(false);
  });

  it("keeps the image named best, final, redo or retake and suggests its sibling", () => {
    const s = suggestExtras(["gel 1", "gel 1 final", "gel 2", "gel 2 best", "gel 3", "gel 4 redo", "gel 4", "gel 5 dim", "gel 5", "gel 6", "gel 6 retake"]);
    expect([...s.keys()].sort()).toEqual(["gel 1", "gel 2", "gel 4", "gel 5 dim", "gel 6"]);
    expect(s.get("gel 2")).toBe("an earlier image of gel 2 best?");
  });

  it("never takes a word that may name a condition (good) for the one kept", () => {
    const s = suggestExtras(["WT_1", "WT_2", "WT_3", "WT_3 good"]);
    expect([...s]).toEqual([["WT_3 good", "another field of WT_3?"]]);
  });

  it("never suggests numbered replicates with no base sample (a time point's 4h_1…4h_7)", () => {
    expect(suggestExtras(["4h_1", "4h_2", "4h_3", "4h_4", "4h_5", "4h_6", "4h_7"]).size).toBe(0);
    expect(suggestExtras(["Gel 2_1", "Gel 2_2", "Gel 2_3"]).size).toBe(0);
  });

  it("suggests nothing when marking would leave the condition with fewer than three samples", () => {
    expect(suggestExtras(["a 1", "a 1_2", "a 2", "a 2_2"]).size).toBe(0);
    expect(suggestExtras(["a 1", "a 1_2", "a 2", "a 3"]).get("a 1_2")).toBe("second field of a 1?");
  });
});

describe("conditionsFromFolders", () => {
  const { draft, notes } = conditionsFromFolders(root, subs);

  it("makes one condition per sub-folder, a dose series in its order (the base gel first), colours in order", () => {
    expect(draft.conditions.map((c) => c.name)).toEqual(["Gelatin", "Alginate 0.5%", "Alginate 1%", "Alginate 1.5%"]);
    expect(draft.conditions.map((c) => c.color)).toEqual([0, 1, 2, 3]);
    expect(draft.folder).toBe(ROOT);
    expect(notes).toEqual([]);
  });

  it("never takes a file named control for a blank: it stays a sample, and Run asks about it", () => {
    for (const c of draft.conditions) {
      expect(c.blanks).toEqual([]);
      expect(names(c.stacks)[0]).toBe("control.oib");
    }
  });

  it("sorts samples naturally and only suggests extras (all stay primary)", () => {
    const a15 = draft.conditions[3]!;
    expect(names(a15.stacks)).toEqual(["control.oib", "dextran 1.oib", "dextran 1_2.oib", "dextran 2.oib", "dextran 2_2.oib", "dextran 3.oib"]);
    expect(a15.stacks.every((s) => s.role === "primary")).toBe(true);
    expect(names(a15.stacks.filter((s) => s.suggestion))).toEqual(["dextran 1_2.oib", "dextran 2_2.oib"]);
    expect(names(draft.conditions[2]!.stacks.filter((s) => s.suggestion))).toEqual(["dextran 3.oib"]);
    expect(draft.conditions[1]!.stacks.some((s) => s.suggestion)).toBe(false);
  });

  it("shares a top-level blank, skips empty folders and notes loose stacks", () => {
    const r: Listing = {
      path: "/d",
      parent: null,
      entries: [e("/d", "A", "folder"), e("/d", "B", "folder"), e("/d", "Empty", "folder"), e("/d", "blank.tif"), e("/d", "stray.tif"), e("/d", "run1", "run")],
    };
    const out = conditionsFromFolders(r, [listing("/d/A", ["a1.tif"]), listing("/d/B", ["b1.tif", "b no fluo.tif"]), { path: "/d/Empty", parent: "/d", entries: [] }]);
    expect(out.draft.conditions.map((c) => [c.name, c.blanks])).toEqual([
      ["A", ["/d/blank.tif"]],
      ["B", ["/d/B/b no fluo.tif"]],
    ]);
    expect(out.notes).toEqual(["Empty has no stacks, so it was left out.", "stray.tif beside the condition folders was left out: it is in none of them."]);
    // listed as left out with why, so the run's record and Methods say it (r37 newlab NL-V)
    expect(out.draft.leftOut).toEqual(["/d/stray.tif"]);
    expect(out.draft.leftOutWhy).toEqual({ "/d/stray.tif": "beside the condition folders, so in no condition" });
    expect(out.draft.leftOutStacks?.map((l) => [l.stack.path, l.from])).toEqual([["/d/stray.tif", null]]);
  });

  it("makes loose files beside one folder a condition of their own, as Explore counts them (r14 ood N5)", () => {
    const pics = listing("/d/Pictures", ["Ctrl_1.png", "Ctrl_2.png", "Ctrl_3.png"]);
    const r: Listing = { ...pics, entries: [...pics.entries, e("/d/Pictures", "Scans", "folder")] };
    const out = conditionsFromFolders(r, [listing("/d/Pictures/Scans", ["s1.jpg", "s2.jpg"])]);
    expect(out.draft.conditions.map((c) => [c.name, c.stacks.length])).toEqual([
      ["Scans", 2],
      ["Pictures", 3],
    ]);
    expect(out.notes).toContain("3 images beside the folder Scans are a condition of their own, “Pictures”.");
    // beside two condition folders they are said as images, and why they are left out
    const two: Listing = { ...pics, entries: [...r.entries, e("/d/Pictures", "Other", "folder")] };
    const left = conditionsFromFolders(two, [listing("/d/Pictures/Scans", ["s1.jpg"]), listing("/d/Pictures/Other", ["o1.jpg"])]);
    expect(left.notes).toContain("3 images beside the condition folders were left out: they are in none of them.");
    expect(left.draft.leftOut).toHaveLength(3);
    // beside one folder they are a condition, so none is left out
    expect(out.draft.leftOut).toBeUndefined();
  });

  it("makes a single condition from a folder of stacks", () => {
    const out = conditionsFromFolders(listing("/d/Gel B", ["sample 2.tif", "unstained.tif", "sample 1.tif"]), []);
    expect(out.draft.conditions).toHaveLength(1);
    expect(out.draft.conditions[0]!.name).toBe("Gel B");
    expect(out.draft.conditions[0]!.stacks.map((s) => s.path)).toEqual(["/d/Gel B/sample 1.tif", "/d/Gel B/sample 2.tif"]);
    expect(out.draft.conditions[0]!.blanks).toEqual(["/d/Gel B/unstained.tif"]);
  });

  it("splits a flat folder into conditions by name prefix, each with the shared blanks", () => {
    const flat = listing("/d/Time course", ["12 h (2).oib", "4h_1.oib", "4h_2.oib", "12 h (1).oib", "4h_3.oib", "Lab Gel no fluoro (1).oib", "Lab Gel no fluoro (2).oib", "12 h (3).oib"]);
    const out = conditionsFromFolders(flat, []);
    expect(out.draft.conditions.map((c) => c.name)).toEqual(["4h", "12 h"]);
    expect(names(out.draft.conditions[0]!.stacks)).toEqual(["4h_1.oib", "4h_2.oib", "4h_3.oib"]);
    for (const c of out.draft.conditions) expect(names(c.blanks.map((path) => ({ path })))).toEqual(["Lab Gel no fluoro (1).oib", "Lab Gel no fluoro (2).oib"]);
    expect(out.draft.conditions.some((c) => c.stacks.some((st) => st.suggestion))).toBe(false);
    expect(out.notes).toEqual(["The folder has no sub-folders, so its stacks were split into conditions by name: 4h, 12 h."]);
  });

  it("gives each material its own blanks when the blank names say which", () => {
    const flat = listing("/d/Two gels", ["Lab Gel 4h_1.tif", "Lab Gel 4h_2.tif", "Hydrogel 4h_1.tif", "Hydrogel 4h_2.tif", "Lab Gel blank.tif", "Hydrogel blank.tif"]);
    const out = conditionsFromFolders(flat, []);
    expect(out.draft.conditions.map((c) => [c.name, names(c.blanks.map((path) => ({ path })))])).toEqual([
      ["Hydrogel 4h", ["Hydrogel blank.tif"]],
      ["Lab Gel 4h", ["Lab Gel blank.tif"]],
    ]);
  });

  it("never takes a Control stack for a blank, numbered or not: it stays a sample, and Run asks", () => {
    const r: Listing = { path: "/d", parent: null, entries: ["Control", "Treated"].map((f) => e("/d", f, "folder")) };
    const out = conditionsFromFolders(r, [listing("/d/Control", ["Control 2.tif", "Control 1.tif"]), listing("/d/Treated", ["t1.tif", "t2.tif", "control (1).tif"])]);
    expect(out.draft.conditions.map((c) => [c.name, names(c.stacks), c.blanks])).toEqual([
      ["Control", ["Control 1.tif", "Control 2.tif"], []],
      ["Treated", ["control (1).tif", "t1.tif", "t2.tif"], []],
    ]);
    // a flat folder of numbered Control and Treated stacks splits into both conditions
    const flat = conditionsFromFolders(listing("/d/Gel", ["Control 1.tif", "Control 2.tif", "Treated 1.tif", "Treated 2.tif", "blank.tif"]), []);
    expect(flat.draft.conditions.map((c) => [c.name, names(c.stacks), names(c.blanks.map((path) => ({ path })))])).toEqual([
      ["Control", ["Control 1.tif", "Control 2.tif"], ["blank.tif"]],
      ["Treated", ["Treated 1.tif", "Treated 2.tif"], ["blank.tif"]],
    ]);
    // alone, a control is a sample too; a name that says it holds no dye is the blank
    expect(conditionsFromFolders(listing("/d/A", ["control 1.tif"]), []).draft.conditions[0]!.blanks).toEqual([]);
    expect(conditionsFromFolders(listing("/d/A", ["no fluo control 1.tif", "s1.tif"]), []).draft.conditions[0]!.blanks).toEqual(["/d/A/no fluo control 1.tif"]);
  });

  it("says in one line how many folders had no stacks", () => {
    const r: Listing = { path: "/d", parent: null, entries: ["A", "E1", "E2", "E3"].map((f) => e("/d", f, "folder")) };
    const empty = (f: string): Listing => ({ path: `/d/${f}`, parent: "/d", entries: [] });
    const out = conditionsFromFolders(r, [listing("/d/A", ["a1.tif"]), empty("E1"), empty("E2"), empty("E3")]);
    expect(out.notes).toEqual(["3 folders have no stacks, so they were left out."]);
  });

  it("splits by name only when every group has at least two stacks", () => {
    const out = conditionsFromFolders(listing("/d/Gel", ["Day 1 (1).tif", "Day 1 (2).tif", "Day 5 (1).tif", "odd.tif"]), []);
    expect(out.draft.conditions.map((c) => c.name)).toEqual(["Gel"]);
  });

  it("ignores images and other files as samples", () => {
    const out = conditionsFromFolders({ path: "/d", parent: null, entries: [e("/d", "A", "folder")] }, [
      { path: "/d/A", parent: "/d", entries: [e("/d/A", "a.tif"), e("/d/A", "preview.png", "image"), e("/d/A", "notes.txt", "other")] },
    ]);
    expect(out.draft.conditions[0]!.stacks.map((s) => s.path)).toEqual(["/d/A/a.tif"]);
  });

  it("never takes a label image for a sample, so images beside their ground truth stay one condition", () => {
    const n = [0, 1, 2];
    const flat: Listing = {
      path: "/d/Series c75",
      parent: "/d",
      entries: [
        ...n.map((i) => e("/d/Series c75", `image-final_000${i}.tif`)),
        ...n.map((i) => ({ ...e("/d/Series c75", `image-labels_000${i}.tif`), labels: true, label_of: `/d/Series c75/image-final_000${i}.tif` })),
        { ...e("/d/Series c75", "image-labels_0009.tif"), labels: true, label_of: "/d/elsewhere/image-final_0009.tif" },
      ],
    };
    const out = conditionsFromFolders(flat, []);
    const finals = ["image-final_0000.tif", "image-final_0001.tif", "image-final_0002.tif"];
    const labels = ["image-labels_0000.tif", "image-labels_0001.tif", "image-labels_0002.tif"];
    // one condition: the label images join it after their images, marked, so Run asks about them
    expect(out.draft.conditions.map((c) => [c.name, names(c.stacks)])).toEqual([["Series c75", [...finals, ...labels]]]);
    expect(out.draft.conditions[0]!.stacks.map((st) => !!st.labels)).toEqual([false, false, false, true, true, true]);
    // files, as the fill's count names them apart from the stacks (r15 quant walk S6)
    expect(out.notes).toContain("3 files are named like a label image or mask (ground truth for scoring, not a sample); Run asks whether to leave them out.");
    expect(out.notes).toContain("image-labels_0009: label image of a file that is not a stack here: nothing to score against it, so it is left out without asking.");
  });

  it("keeps a lone mask as a marked sample, and never takes a numbered control for a blank once the masks are counted", () => {
    const c: Listing = { path: "/d/Control", parent: "/d", entries: [{ ...e("/d/Control", "Control 1 mask.tif"), labels: true }, { ...e("/d/Control", "Control 2 mask.tif"), labels: true }, e("/d/Control", "Control 3.tif")] };
    const t: Listing = { path: "/d/Treated", parent: "/d", entries: ["Treated 1.tif", "Treated 2.tif"].map((f) => e("/d/Treated", f)) };
    const r: Listing = { path: "/d", parent: null, entries: ["Control", "Treated"].map((f) => e("/d", f, "folder")) };
    const out = conditionsFromFolders(r, [c, t]);
    const control = out.draft.conditions[0]!;
    expect(control.blanks).toEqual([]);
    expect(names(control.stacks)).toEqual(["Control 1 mask.tif", "Control 2 mask.tif", "Control 3.tif"]);
    expect(control.stacks.map((st) => !!st.labels)).toEqual([true, true, false]);
  });

  it("sorts a folder series by its varying number (c00 … c75)", () => {
    const series = ["Series_c75", "Series", "Series_c25", "Series_c50"];
    const r: Listing = { path: "/d", parent: null, entries: series.map((f) => e("/d", f, "folder")) };
    const out = conditionsFromFolders(r, series.map((f) => listing(`/d/${f}`, ["image-final_0000.tif"])));
    expect(out.draft.conditions.map((c) => c.name)).toEqual(["Series", "Series_c25", "Series_c50", "Series_c75"]);
  });
});

describe("the control from folder names", () => {
  it("is the one condition named as a control, put first and drawn in grey", () => {
    const r: Listing = { path: "/d", parent: null, entries: ["Treated", "Control", "Other"].map((f) => e("/d", f, "folder")) };
    const out = conditionsFromFolders(r, ["Treated", "Control", "Other"].map((f) => listing(`/d/${f}`, ["a.tif"])));
    expect(out.draft.conditions.map((c) => [c.name, c.color])).toEqual([
      ["Control", CONTROL_SERIES],
      ["Other", 0],
      ["Treated", 1],
    ]);
    expect(out.draft.control).toBe(out.draft.conditions[0]!.id);
  });

  it("is not guessed when no folder, or more than one, says so", () => {
    expect(conditionsFromFolders(root, subs).draft.control).toBeNull();
    const two: Listing = { path: "/d", parent: null, entries: ["ctrl A", "Vehicle"].map((f) => e("/d", f, "folder")) };
    expect(conditionsFromFolders(two, ["ctrl A", "Vehicle"].map((f) => listing(`/d/${f}`, ["a.tif"]))).draft.control).toBeNull();
    expect(isControlName("untreated cells")).toBe(true);
    expect(isControlName("Controlled release")).toBe(false);
  });
});

describe("fillSummary", () => {
  it("counts what a fill makes, as it will make it, before it is confirmed", () => {
    expect(fillSummary(conditionsFromFolders(root, subs))).toBe("4 conditions, 19 stacks");
    const one = listing("/data/one", ["a.oib", "b.oib"]);
    expect(fillSummary(conditionsFromFolders(one, []))).toBe("1 condition, 2 stacks");
    expect(fillSummary(conditionsFromFolders(listing("/data/none", ["notes"], "other"), []))).toBe("No stacks here or in its sub-folders");
    // a folder of pictures an analysis of stacks cannot read says what it holds (r15 Live/Dead R15-4)
    const pngs = listing("/data/png", ["Ctl_1.png", "Ctl_2.png", "Dead_1.png"], "image");
    expect(fillSummary(conditionsFromFolders(pngs, []))).toBe("3 single pictures (PNG, JPEG) here, and this analysis reads TIFF, OIB, CZI, LIF or ND2 files");
  });
});

describe("folder names with spaces around them", () => {
  it("are trimmed as condition names, the folders' paths kept as they are, and a clash it would make is said", () => {
    const R = "/data/names";
    const root: Listing = { path: R, parent: "/data", entries: ["   leading", "trailing ", "Gel", "Gel "].map((n) => e(R, n, "folder")) };
    const subs = ["   leading", "trailing ", "Gel", "Gel "].map((n) => listing(`${R}/${n}`, ["s1.tif"]));
    const { draft, notes } = conditionsFromFolders(root, subs);
    expect(draft.conditions.map((c) => c.name)).toEqual(["Gel", "Gel", "leading", "trailing"]);
    expect(draft.conditions[2]!.stacks[0]!.path).toBe(`${R}/   leading/s1.tif`);
    expect(notes).toContain("The folders “Gel” and “Gel ” both read “Gel” without the spaces around them: rename one condition.");
  });
});

describe("nested folders", () => {
  // Control/{blank, day 1/{s1,s2}, day 7/{s1,s2}}, Treated likewise: the stacks are two levels down
  const N = "/data/nested";
  const nestedRoot: Listing = { path: N, parent: "/data", entries: [e(N, "Control", "folder"), e(N, "Treated", "folder")] };
  const level = (cond: string): Listing => ({ path: `${N}/${cond}`, parent: N, entries: [e(`${N}/${cond}`, "blank.tif"), e(`${N}/${cond}`, "day 1", "folder"), e(`${N}/${cond}`, "day 7", "folder")] });
  const leaves = ["Control", "Treated"].flatMap((c) => ["day 1", "day 7"].map((d) => listing(`${N}/${c}/${d}`, ["s1.tif", "s2.tif"])));
  const tree = [level("Control"), level("Treated"), ...leaves];

  it("makes each deepest folder a condition named by its path (Control › day 1), its parent's blank shared", () => {
    const filled = conditionsFromFolders(nestedRoot, tree);
    const { draft, notes, nested } = filled;
    expect(draft.conditions.map((c) => c.name)).toEqual(["Control › day 1", "Control › day 7", "Treated › day 1", "Treated › day 7"]);
    expect(draft.conditions[0]!.blanks).toEqual([`${N}/Control/blank.tif`]);
    expect(draft.conditions[2]!.blanks).toEqual([`${N}/Treated/blank.tif`]);
    expect(names(draft.conditions[1]!.stacks)).toEqual(["s1.tif", "s2.tif"]);
    expect(nested).toBe("split");
    expect(notes).toContain("Control and Treated hold their stacks in sub-folders, so each sub-folder is a condition.");
    expect(fillSummary(filled)).toBe("4 conditions, 8 stacks");
    // two conditions under Control: neither is guessed, both are named in the question (r14 ood M8)
    const asked = controlQuestion(draft)!;
    expect(asked).toBe("Control › day 1 and Control › day 7 each look like a control. Choose one under Control condition, or leave none.");
    expect(noteHolds(asked, draft)).toBe(true);
    expect(noteHolds(asked, { ...draft, control: draft.conditions[0]!.id })).toBe(false);
  });

  it("or, when chosen, groups everything under each first folder into one condition, its stacks labelled by sub-folder", () => {
    const { draft, nested, notes } = conditionsFromFolders(nestedRoot, tree, "group");
    expect(nested).toBe("group");
    expect(draft.conditions.map((c) => c.name)).toEqual(["Control", "Treated"]);
    expect(draft.control).toBe(draft.conditions[0]!.id);
    const control = draft.conditions[0]!;
    expect(control.blanks).toEqual([`${N}/Control/blank.tif`]);
    expect(control.stacks.map((s) => s.label)).toEqual(["day 1 s1", "day 1 s2", "day 7 s1", "day 7 s2"]);
    expect(notes).toContain("Control and Treated hold their stacks in sub-folders: each condition takes the stacks of all its sub-folders.");
  });

  it("reads a two-level layout whose second level repeats the same names (batch A › Control, batch B › Control)", () => {
    const D = "/data/dup";
    const dupRoot: Listing = { path: D, parent: "/data", entries: [e(D, "batch A", "folder"), e(D, "batch B", "folder")] };
    const batches = ["batch A", "batch B"].map((b): Listing => ({ path: `${D}/${b}`, parent: D, entries: [e(`${D}/${b}`, "Control", "folder"), e(`${D}/${b}`, "Treated", "folder")] }));
    const cells = ["batch A", "batch B"].flatMap((b) => ["Control", "Treated"].map((c) => listing(`${D}/${b}/${c}`, ["blank.tif", "sample 1.tif", "sample 2.tif"])));
    const filled = conditionsFromFolders(dupRoot, [...batches, ...cells]);
    expect(filled.draft.conditions.map((c) => c.name)).toEqual(["batch A › Control", "batch A › Treated", "batch B › Control", "batch B › Treated"]);
    expect(filled.draft.conditions.every((c) => c.stacks.length === 2 && c.blanks.length === 1)).toBe(true);
    expect(fillSummary(filled)).toBe("4 conditions, 8 stacks");
  });

  it("never says there are no stacks when it did not read every level: it says how deep it read", () => {
    const deep: Listing = { path: "/data/deep", parent: "/data", entries: [e("/data/deep", "a", "folder")] };
    const a: Listing = { path: "/data/deep/a", parent: "/data/deep", entries: [e("/data/deep/a", "b", "folder")] };
    expect(fillSummary(conditionsFromFolders(deep, [a], "split", true))).toBe("No stacks in its first 3 levels of sub-folders");
  });
});

describe("the fill's notes, while they still hold", () => {
  const cond = (id: string, name: string) => ({ id, name, color: 0, blanks: [], stacks: [] });
  const draft = { folder: "/d", control: null, conditions: [cond("a", "4h"), cond("b", "12 h")] };
  const split = "The folder has no sub-folders, so its stacks were split into conditions by name: 4h, 12 h.";

  it("drop the split note once a condition is renamed or added, and the control question once a control is chosen", () => {
    expect(noteHolds(split, draft)).toBe(true);
    expect(noteHolds(split, { ...draft, conditions: [cond("b", "12 h"), cond("a", "4h")] })).toBe(true);
    expect(noteHolds(split, { ...draft, conditions: [cond("a", "4 h"), cond("b", "12 h")] })).toBe(false);
    expect(noteHolds(split, { ...draft, conditions: [...draft.conditions, cond("c", "x")] })).toBe(false);
    const ask = controlQuestion(draft)!;
    expect(noteHolds(ask, draft)).toBe(true);
    expect(noteHolds(ask, { ...draft, control: "a" })).toBe(false);
    expect(noteHolds("2 folders have no stacks, so they were left out.", { ...draft, control: "a" })).toBe(true);
  });

  it("drop the note on label images once none is left among the conditions", () => {
    const note = labelsNote(2);
    const withLabels = { ...draft, conditions: [{ ...cond("a", "4h"), stacks: [{ id: "s", path: "/d/a_mask.tif", label: null, role: "primary" as const, suggestion: null, labels: true }] }] };
    expect(noteHolds(note, withLabels)).toBe(true);
    expect(noteHolds(note, draft)).toBe(false);
    expect(noteHolds(labelsNote(1), withLabels)).toBe(true);
  });

  it("drop the note on folders read through their sub-folders once none of their conditions is left", () => {
    const nested = "Gel A and Gel B hold their stacks in sub-folders, so each sub-folder is a condition.";
    const of = (...names: string[]) => ({ ...draft, conditions: names.map((n, i) => cond(`c${i}`, n)) });
    expect(noteHolds(nested, of("Gel A › day 1", "Gel B › day 1"))).toBe(true);
    expect(noteHolds(nested, of("Gel B › day 1"))).toBe(true);
    expect(noteHolds(nested, of("Other"))).toBe(false);
    expect(noteHolds("Gel A holds its stacks in sub-folders: it takes the stacks of all its sub-folders.", of("Gel A"))).toBe(true);
    expect(noteHolds("Gel A holds its stacks in sub-folders: it takes the stacks of all its sub-folders.", of())).toBe(false);
  });
});

describe("a copy of a stack beside it", () => {
  it("is never measured as a sample: it is left out, saying which stack is measured instead", () => {
    const dir = `${ROOT}/Gel A`;
    const copy: Entry = { ...e(dir, "sample 1.tiff"), derived: true };
    const top: Listing = { path: ROOT, parent: null, entries: [e(ROOT, "Gel A", "folder"), e(ROOT, "Gel B", "folder")] };
    const gelA: Listing = { path: dir, parent: ROOT, entries: [e(dir, "sample 1.tif"), copy, e(dir, "sample 2.tif")] };
    const gelB = listing(`${ROOT}/Gel B`, ["sample 1.tif", "sample 2.tif"]);
    const { draft } = conditionsFromFolders(top, [gelA, gelB]);
    expect(draft.conditions.flatMap((c) => names(c.stacks))).not.toContain("sample 1.tiff");
    expect(draft.leftOut).toEqual([copy.path]);
    expect(draft.leftOutWhy?.[copy.path]).toBe("named as sample 1.tif in another format, which is measured instead");
    // a preview picture beside a raw stack is no stack at all: never listed as left out
    const preview: Entry = { ...e(dir, "sample 2.png", "image"), derived: true };
    const withPreview = conditionsFromFolders(top, [{ ...gelA, entries: [...gelA.entries, preview] }, gelB]);
    expect(withPreview.draft.leftOut).toEqual([copy.path]);
  });

  it("is listed as left out, with why, when pictures are read as stacks (a 2D analysis)", () => {
    const dir = `${ROOT}/Gel A`;
    const rgb: Entry = { ...e(dir, "s1_rgb.png", "image"), derived: true, derived_from: "s1.tif" };
    const top: Listing = { path: ROOT, parent: null, entries: [e(ROOT, "Gel A", "folder"), e(ROOT, "Gel B", "folder")] };
    const gelA = withPictures({ path: dir, parent: ROOT, entries: [e(dir, "s1.tif"), rgb, e(dir, "s2.png", "image")] });
    const gelB = withPictures(listing(`${ROOT}/Gel B`, ["s1.tif", "s2.tif"]));
    const { draft } = conditionsFromFolders(top, [gelA, gelB]);
    expect(draft.conditions.flatMap((c) => names(c.stacks))).not.toContain("s1_rgb.png");
    expect(draft.conditions.flatMap((c) => names(c.stacks))).toContain("s2.png");
    expect(draft.leftOut).toEqual([rgb.path]);
    expect(draft.leftOutWhy?.[rgb.path]).toBe("taken by its name for a preview of s1.tif, which is measured instead");
  });
});

describe("the planes of stacks saved plane by plane beside other images", () => {
  it("are no stacks to fill, and the folder says whose planes they are and what to do", () => {
    const dir = `${ROOT}/Gel A`;
    const plane = (name: string, stack: string): Entry => ({ ...e(dir, name), plane_of: stack });
    const top: Listing = { path: ROOT, parent: null, entries: [e(ROOT, "Gel A", "folder"), e(ROOT, "Gel B", "folder")] };
    const gelA: Listing = { path: dir, parent: ROOT, entries: [e(dir, "overview.tif"), plane("s1_z00.tif", "s1"), plane("s1_z01.tif", "s1"), plane("s2_z00.tif", "s2"), plane("s2_z01.tif", "s2")] };
    const gelB = listing(`${ROOT}/Gel B`, ["sample 1.tif", "sample 2.tif"]);
    const { draft, notes } = conditionsFromFolders(top, [gelA, gelB]);
    expect(draft.conditions.flatMap((c) => names(c.stacks))).toEqual(["overview.tif", "sample 1.tif", "sample 2.tif"]);
    expect(notes).toContain("Gel A holds 4 plane files of 2 stacks (s1 and s2) beside other images, so no run reads them: put each stack's planes in a folder of its own.");
    // a folder of planes only is one input, and says nothing
    expect(conditionsFromFolders(top, [listing(dir, ["Series"]), gelB]).notes.filter((n) => /plane/.test(n))).toEqual([]);
  });
});

describe("a single picture among a z-stack analysis's stacks (r14 walk-1 N-2)", () => {
  it("is listed as left out of its condition, with why, and said in the fill's notes: never dropped without a word", () => {
    const dir = `${ROOT}/Gel β`;
    const top: Listing = { path: ROOT, parent: null, entries: [e(ROOT, "Gel β", "folder"), e(ROOT, "Gel B", "folder")] };
    const gel: Listing = { path: dir, parent: ROOT, entries: [e(dir, "Probe_01.tif"), e(dir, "Probe_02.tif"), e(dir, "snapshot.png", "image")] };
    const { draft, notes } = conditionsFromFolders(top, [gel, listing(`${ROOT}/Gel B`, ["s1.tif", "s2.tif"])]);
    const png = `${dir}/snapshot.png`;
    expect(draft.conditions.flatMap((c) => names(c.stacks))).not.toContain("snapshot.png");
    expect(draft.leftOut).toEqual([png]);
    expect(draft.leftOutWhy?.[png]).toBe(PICTURE_WHY);
    expect(draft.leftOutStacks?.[0]).toMatchObject({ from: draft.conditions.find((c) => c.name === "Gel β")!.id, fromName: "Gel β" });
    expect(notes).toContain("snapshot.png is a single picture, not a z-stack, so this analysis cannot measure it: left out of the run.");
    // a 2D analysis reads it as a sample: nothing is left out
    const as2d = conditionsFromFolders(withPictures(top), [withPictures(gel)]);
    expect(as2d.draft.leftOut ?? []).toEqual([]);
    expect(as2d.draft.conditions.flatMap((c) => names(c.stacks))).toContain("snapshot.png");
  });

  it("says a stack's preview or a picture's copy is left out, though no sample (r15 walk N1 (copies), paper G8)", () => {
    const dir = `${ROOT}/Gel A`;
    const top: Listing = { path: ROOT, parent: null, entries: [e(ROOT, "Gel A", "folder"), e(ROOT, "Gel B", "folder")] };
    const gel: Listing = { path: dir, parent: ROOT, entries: [e(dir, "s1.tif"), e(dir, "s2.tif"), { ...e(dir, "s1 MIP.png", "image"), derived: true }] };
    const { draft, notes } = conditionsFromFolders(top, [gel, listing(`${ROOT}/Gel B`, ["s1.tif", "s2.tif"])]);
    expect(notes).toContain("s1 MIP.png is a preview or copy of a file beside it: left out of the run.");
    expect(draft.leftOut ?? []).toEqual([]); // the run records it itself, never twice
  });

  it("names a preview two conditions share with its folder (r33 app-real N2)", () => {
    const folder = (name: string): Listing => {
      const dir = `${ROOT}/${name}`;
      return { path: dir, parent: ROOT, entries: [e(dir, "s1.tif"), e(dir, "s2.tif"), { ...e(dir, "s1 MIP.png", "image"), derived: true }, { ...e(dir, "s2 MIP.png", "image"), derived: true }] };
    };
    const top: Listing = { path: ROOT, parent: null, entries: [e(ROOT, "Gel A", "folder"), e(ROOT, "Gel B", "folder")] };
    const { notes } = conditionsFromFolders(top, [folder("Gel A"), folder("Gel B")]);
    expect(notes).toContain("4 pictures (Gel A/s1 MIP.png, Gel A/s2 MIP.png, Gel B/s1 MIP.png and Gel B/s2 MIP.png) are previews or copies of files beside them: left out of the run.");
  });

  it("says a picture beside conditions made from names comes from none of them (r15 walk R15-2)", () => {
    const top: Listing = { path: ROOT, parent: null, entries: [...["g1_1.tif", "g1_2.tif", "g2_1.tif", "g2_2.tif"].map((n) => e(ROOT, n)), e(ROOT, "pic.bmp", "image")] };
    const { draft } = conditionsFromFolders(top, []);
    expect(draft.conditions.length).toBeGreaterThan(0);
    expect(draft.leftOutStacks?.find((l) => l.stack.path === `${ROOT}/pic.bmp`)).toMatchObject({ from: null });
  });

  it("names pictures of one name in two conditions with their folder (r15 walk R3)", () => {
    const [a, b] = [`${ROOT}/A`, `${ROOT}/B`];
    const top: Listing = { path: ROOT, parent: null, entries: [e(ROOT, "A", "folder"), e(ROOT, "B", "folder")] };
    const sub = (dir: string): Listing => ({ path: dir, parent: ROOT, entries: [e(dir, "s1.tif"), e(dir, "s2.tif"), e(dir, "pic.bmp", "image")] });
    const { notes } = conditionsFromFolders(top, [sub(a), sub(b)]);
    expect(notes).toContain("2 pictures (A/pic.bmp and B/pic.bmp) are single pictures, not z-stacks, so this analysis cannot measure them: left out of the run.");
  });
});
