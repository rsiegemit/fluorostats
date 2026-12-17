// Filling from folders named in many ways, beyond any one lab's naming.
import { describe, expect, it } from "vitest";
import { differentSamples, eachSampleACondition } from "./fill";
import { makeStack as stackAt } from "./model";
import type { Entry, Listing } from "@/api/types";
import { conditionsFromFolders, noteHolds, withoutBlankOffer } from "./fill";
import { editStacks } from "./stackEdits";
import type { Draft as SampleDraft } from "./draft";

const e = (dir: string, name: string, kind: Entry["kind"] = "volume"): Entry => ({ name, path: `${dir}/${name}`, kind, size: null, modified: 0, format: null, reader_missing: null });
const listing = (path: string, files: string[]): Listing => ({ path, parent: null, entries: files.map((n) => e(path, n)) });
const names = (paths: readonly string[]) => paths.map((p) => p.split("/").pop());

/** A flat folder's fill: each condition's name, stacks and blanks. */
const split = (files: string[], usesBlanks = true) =>
  conditionsFromFolders(listing("/d/Flat", files), [], "split", false, usesBlanks).draft.conditions.map((c) => [c.name, names(c.stacks.map((s) => s.path)), names(c.blanks)]);

describe("a flat folder split by name", () => {
  it.each([
    [["Sample_A_rep1.tif", "Sample_A_rep2.tif", "Sample_B_rep1.tif", "Sample_B_rep2.tif"], ["Sample_A", "Sample_B"]],
    [["ctrl-01.tif", "ctrl-02.tif", "drug-01.tif", "drug-02.tif"], ["ctrl", "drug"]],
    [["WT_1.tif", "WT_2.tif", "KO_1.tif", "KO_2.tif"], ["WT", "KO"]], // WT: the control, first
    [["0nM_1.tif", "0nM_2.tif", "10nM_1.tif", "10nM_2.tif"], ["0nM", "10nM"]],
    [["t=0_1.tif", "t=0_2.tif", "t=24_1.tif", "t=24_2.tif"], ["t=0", "t=24"]],
    [["4 h (1).tif", "4 h (2).tif", "1 day (1).tif", "1 day (2).tif"], ["1 day", "4 h"]],
    [["-20C_1.tif", "-20C_2.tif", "4C_1.tif", "4C_2.tif", "37C_1.tif", "37C_2.tif"], ["4C", "37C", "-20C"]], // natural order: a trend orders them by value
    [["Gélatine 1.tif", "Gélatine 2.tif", "Agarose 1.tif", "Agarose 2.tif"], ["Agarose", "Gélatine"]],
    [["明胶_1.tif", "明胶_2.tif", "对照_1.tif", "对照_2.tif"], ["对照", "明胶"]],
    [["ゼラチン 1.tif", "ゼラチン 2.tif", "コントロール 1.tif", "コントロール 2.tif"], ["コントロール", "ゼラチン"]],
    // "short" or "deep" name the material unless they follow the replicate number
    [["short fibre 1.tif", "short fibre 2.tif", "long fibre 1.tif", "long fibre 2.tif"], ["long fibre", "short fibre"]],
    [["deep 1.tif", "deep 2.tif", "shallow 1.tif", "shallow 2.tif"], ["deep", "shallow"]],
  ])("splits %j by name", (files, conditions) => {
    expect(split(files).map(([n]) => n)).toEqual(conditions);
  });

  it("keeps a name held by one stack a condition of its own, said, beside the names of two (r35 real-data N5)", () => {
    const files = ["4h_1.tif", "4h_2.tif", "72 h (1).tif", "72 h (2).tif", "12 h (2).tif"];
    const filled = conditionsFromFolders(listing("/d/Flat", files), [], "split", false, true);
    expect(filled.draft.conditions.map((c) => [c.name, c.stacks.length])).toEqual([["4h", 2], ["12 h", 1], ["72 h", 2]]);
    expect(filled.notes.join("\n")).toContain("“12 h” holds one stack, so it is a condition of its own");
    // leaving that condition out takes its note with it, and Undo brings it back (r37 walk L1)
    const stray = filled.notes.find((n) => n.includes("holds one stack"))!;
    const without = { ...filled.draft, conditions: filled.draft.conditions.filter((c) => c.name !== "12 h") };
    expect(noteHolds(stray, filled.draft)).toBe(true);
    expect(noteHolds(stray, without)).toBe(false);
    // leaving out its lone stack alone empties the condition: the note goes the same, and Undo (the earlier draft) brings it back (r38 real-data N2)
    const lone = filled.draft.conditions.find((c) => c.name === "12 h")!.stacks[0]!;
    const emptied = editStacks(filled.draft, { type: "removeStacks", stackIds: [lone.id] });
    expect(emptied.conditions.find((c) => c.name === "12 h")!.stacks).toHaveLength(0);
    expect(noteHolds(stray, emptied)).toBe(false);
    expect(noteHolds(stray, filled.draft)).toBe(true);
  });

  it("finds the condition at any place of the names, never a date or replicate", () => {
    const files = ["2024-03-01_KO_rep1_ch-Hoechst.tif", "2024-03-01_WT_rep1_ch-Hoechst.tif", "2024-03-02_KO_rep2_ch-Hoechst.tif", "2024-03-02_WT_rep2_ch-Hoechst.tif"];
    expect(split(files).map(([n]) => n)).toEqual(["WT", "KO"]);
  });

  it("keeps a sample re-imaged under a word after its number (1_3 deep2) in its own condition", () => {
    expect(split(["1_1.tif", "1_2.tif", "1_3.tif", "1_3 deep.tif", "1_3 deep2.tif", "2_1.tif", "2_2.tif", "2_3 deep.tif"]).map(([n, s]) => [n, s])).toEqual([
      ["1", ["1_1.tif", "1_2.tif", "1_3.tif", "1_3 deep.tif", "1_3 deep2.tif"]],
      ["2", ["2_1.tif", "2_2.tif", "2_3 deep.tif"]],
    ]);
  });
});

describe("blanks in a fill", () => {
  const files = ["A_1.tif", "A_2.tif", "B_1.tif", "B_2.tif", "no dye.tif"];

  it("are taken for an analysis that takes them, by a name that says so", () => {
    expect(split(files)).toEqual([
      ["A", ["A_1.tif", "A_2.tif"], ["no dye.tif"]],
      ["B", ["B_1.tif", "B_2.tif"], ["no dye.tif"]],
    ]);
  });

  it("are never taken for an analysis without blanks: one of no group is set aside, left out until put back, and said", () => {
    expect(split(files, false)).toEqual([
      ["A", ["A_1.tif", "A_2.tif"], []],
      ["B", ["B_1.tif", "B_2.tif"], []],
    ]);
    const flatRoot: Listing = { path: "/d", parent: null, entries: files.map((f) => e("/d", f, "volume")) };
    const out = conditionsFromFolders(flatRoot, [], "auto", false, false);
    expect(out.draft.leftOut).toEqual(["/d/no dye.tif"]);
    expect(out.draft.leftOutWhy).toEqual({ "/d/no dye.tif": "named like a blank, and in no condition" });
    // set aside from no condition: never said to come from the first one
    expect(out.draft.leftOutStacks?.map((x) => [x.stack.path, x.from])).toEqual([["/d/no dye.tif", null]]);
    expect(out.notes).toContain(
      "no dye.tif is named like a blank and belongs to no condition, so it is left out of the run: put it back to measure it as a sample, or choose an analysis that takes blanks to use it as one.",
    );
    // the analyses that take blanks named, so the note says which to choose (r15 walk-6 N6)
    expect(conditionsFromFolders(flatRoot, [], "auto", false, false, ["Dye penetration with depth"]).notes).toContain(
      "no dye.tif is named like a blank and belongs to no condition, so it is left out of the run: put it back to measure it as a sample, or choose an analysis that takes blanks (Dye penetration with depth) to use it as one.",
    );
    // with an analysis that takes blanks chosen since (the conditions edited, so not filled again), the offer goes (r41 TC-1)
    const offered = conditionsFromFolders(flatRoot, [], "auto", false, false, ["Dye penetration with depth"]).notes.find((n) => n.includes("no dye.tif"))!;
    expect(withoutBlankOffer(offered, true)).toBe("no dye.tif is named like a blank and belongs to no condition, so it is left out of the run: put it back to measure it as a sample.");
    expect(withoutBlankOffer(offered, false)).toBe(offered);
    // with blanks taken, it is every condition's blank, never left out
    expect(conditionsFromFolders(flatRoot, []).draft.leftOut).toBeUndefined();
    const r: Listing = { path: "/d", parent: null, entries: [e("/d", "A", "folder")] };
    const one = conditionsFromFolders(r, [listing("/d/A", ["s1.tif", "blank.tif"])], "split", false, false).draft.conditions[0]!;
    expect([names(one.stacks.map((s) => s.path)), one.blanks]).toEqual([["blank.tif", "s1.tif"], []]);
  });

  // r16 depth D-4: a file named like a blank beside the condition folders was only left out, never asked about
  it("beside the condition folders are left out until put back, and said, not only counted among the stray files", () => {
    const r: Listing = { path: "/d", parent: null, entries: [e("/d", "A", "folder"), e("/d", "B", "folder"), e("/d", "no TRITC 1.tif", "volume"), e("/d", "stray.tif", "volume")] };
    const out = conditionsFromFolders(r, [listing("/d/A", ["a1.tif"]), listing("/d/B", ["b1.tif"])]);
    // the stray file is left out and listed too (r37 newlab NL-V), so the run's record says it
    expect(out.draft.leftOut).toEqual(["/d/no TRITC 1.tif", "/d/stray.tif"]);
    expect(out.draft.leftOutStacks?.map((x) => [x.stack.path, x.from])).toEqual([["/d/no TRITC 1.tif", null], ["/d/stray.tif", null]]);
    expect(out.notes).toContain("stray.tif beside the condition folders was left out: it is in none of them.");
    expect(out.notes.find((n) => n.startsWith("no TRITC 1.tif"))).toMatch(/is named like a blank and belongs to no condition, so it is left out of the run: put it back/);
  });

  it("are never a Control condition's stacks, and a lone control never stops a split", () => {
    const r: Listing = { path: "/d", parent: null, entries: ["Control", "Treated"].map((f) => e("/d", f, "folder")) };
    const out = conditionsFromFolders(r, [listing("/d/Control", ["control_a.tif", "control_b.tif", "control_c.tif"]), listing("/d/Treated", ["treated_a.tif", "treated_b.tif"])]);
    expect(out.draft.conditions.map((c) => [c.name, names(c.stacks.map((s) => s.path)), c.blanks])).toEqual([
      ["Control", ["control_a.tif", "control_b.tif", "control_c.tif"], []],
      ["Treated", ["treated_a.tif", "treated_b.tif"], []],
    ]);
    expect(split(["control.tif", "A_1.tif", "A_2.tif", "B_1.tif", "B_2.tif"]).map(([n, s]) => [n, s])).toEqual([
      ["control", ["control.tif"]], // named as the control: first
      ["A", ["A_1.tif", "A_2.tif"]],
      ["B", ["B_1.tif", "B_2.tif"]],
    ]);
    expect(split(["uncontrolled_1.tif", "uncontrolled_2.tif", "controlled_1.tif", "controlled_2.tif"]).map(([n, , b]) => [n, b])).toEqual([
      ["controlled", []],
      ["uncontrolled", []],
    ]);
  });
});

describe("one condition of different samples", () => {
  const lone = (paths: string[], more: Partial<SampleDraft> = {}): SampleDraft => ({ folder: "/d", control: null, conditions: [{ id: "c1", name: "d", color: 0, blanks: ["/d/blank.tif"], stacks: paths.map((p) => stackAt(p)) }], ...more });

  it("finds stacks named apart pooled in one condition, never replicates of one", () => {
    expect(differentSamples(lone(["/d/a1.tif", "/d/b7.tif", "/d/Zelle ü.tif"]))).toEqual([
      ["/d/a1.tif", "a"],
      ["/d/b7.tif", "b"],
      ["/d/Zelle ü.tif", "Zelle ü"],
    ]);
    expect(differentSamples(lone(["/d/d1 (1).tif", "/d/d1 (2).tif", "/d/d1 (3).tif"]))).toBeNull();
    expect(differentSamples(lone(["/d/1.tif", "/d/2.tif", "/d/3.tif"]))).toBeNull();
    expect(differentSamples(lone(["/d/WT_rep1.tif", "/d/WT_rep2.tif"]))).toBeNull();
    expect(differentSamples(lone(["/d/only.tif"]))).toBeNull();
    // two conditions are already compared
    const two = lone(["/d/a.tif", "/d/b.tif"]);
    expect(differentSamples({ ...two, conditions: [...two.conditions, { ...two.conditions[0]!, id: "c2", name: "e" }] })).toBeNull();
  });

  it("makes each a condition of its own in one step, with the blanks it had", () => {
    const split = eachSampleACondition(lone(["/d/a1.tif", "/d/b7.tif", "/d/c3.tif"]));
    expect(split.conditions.map((c) => [c.name, c.stacks.map((st) => st.path), c.blanks])).toEqual([
      ["a", ["/d/a1.tif"], ["/d/blank.tif"]],
      ["b", ["/d/b7.tif"], ["/d/blank.tif"]],
      ["c", ["/d/c3.tif"], ["/d/blank.tif"]],
    ]);
    expect(new Set(split.conditions.map((c) => c.color)).size).toBe(3);
    const same = lone(["/d/x (1).tif", "/d/x (2).tif"]);
    expect(eachSampleACondition(same)).toBe(same);
  });
});
