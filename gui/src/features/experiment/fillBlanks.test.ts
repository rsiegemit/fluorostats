import { describe, expect, it } from "vitest";
import type { Entry, Listing } from "@/api/types";
import { blankFolderFiles, conditionsFromFolders, keepBlanksImagedLike } from "./fill";
import { emptyDraft, reducer } from "./model";
import { flatStacks } from "./stackEdits";

const listing = (path: string, names: string[]): Listing => ({
  path,
  parent: null,
  entries: names.map((name): Entry => ({ name, path: `${path}/${name}`, kind: "volume", size: null, modified: 0, format: null, reader_missing: null })),
});
const last = (path: string) => path.split("/").pop();
/** Each condition as [name, stacks, its blanks' file names]. */
const shape = (d: { conditions: { name: string; stacks: unknown[]; blanks: string[] }[] }) => d.conditions.map((c) => [c.name, c.stacks.length, c.blanks.map(last)]);

describe("a flat folder's conditions and their blanks", () => {
  it("splits by material, not by imaging depth, and gives each its numbered blanks", () => {
    const flat = listing("/d/Extruded", ["1_1.oib", "1_2.oib", "1_3.oib", "1_3 deep.oib", "1_3 deep2.oib", "2_1.oib", "2_2.oib", "2_3 deep.oib", "2_3 deep2.oib"]);
    const blanks = ["1 no fluo.oib", "1 no fluo2 30st.oib", "2 no fluoro 30.oib", "2 no fluoro 100.oib"];
    const out = conditionsFromFolders(listing("/d/Extruded", [...flat.entries.map((e) => e.name), ...blanks]), []);
    expect(shape(out.draft)).toEqual([
      ["1", 5, ["1 no fluo.oib", "1 no fluo2 30st.oib"]],
      ["2", 4, ["2 no fluoro 30.oib", "2 no fluoro 100.oib"]],
    ]);
  });

  it("splits by a shared first word when the full names do not group, and by the same words in any order", () => {
    const flat = listing("/d/Gels", ["Lab Gel Dextra.oib", "Lab Gel Dextran deep (1).oib", "Hydrogel Dextran deep.oib", "Hydrogel Dextran deep2 (1).oib", "Hydrogel Dextran.oib", "Lab no fluo.oib", "Hydrogel no fluo.oib"]);
    expect(shape(conditionsFromFolders(flat, []).draft)).toEqual([
      ["Hydrogel", 3, ["Hydrogel no fluo.oib"]],
      ["Lab", 2, ["Lab no fluo.oib"]],
    ]);
    const bag = conditionsFromFolders(listing("/d/H", ["Hydrogel 14D middle new1.tif", "Hydrogel 14D new middle3.tif", "Hydrogel 7D a.tif", "Hydrogel 7D a (2).tif"]), []);
    expect(shape(bag.draft)).toEqual([
      ["Hydrogel 7D a", 2, []],
      ["Hydrogel 14D middle new", 2, []],
    ]);
  });

  it("keeps the blanks that reach a condition's deepest stack, else those imaged like most of its stacks, and says which were set aside", () => {
    const names = ["1_1", "1_2", "1_3 deep", "2_1", "2_2", "1 no fluo", "1 no fluo2 30st", "1 no fluo2", "2 no fluoro 30"];
    const filled = conditionsFromFolders(listing("/d/Extruded", names.map((n) => `${n}.oib`)), []);
    const at = (n: string) => `/d/Extruded/${n}.oib`;
    const imaging = new Map([
      ...["1_1", "1_2", "2_1", "2_2", "2 no fluoro 30"].map((n) => [at(n), { slices: 30, yx: [1024, 1024] as const }] as const),
      [at("1_3 deep"), { slices: 100, yx: [512, 512] as const }],
      [at("1 no fluo"), { slices: 55, yx: [1024, 1024] as const }],
      [at("1 no fluo2 30st"), { slices: 31, yx: [1024, 1024] as const }],
      [at("1 no fluo2"), { slices: 100, yx: [512, 512] as const }],
    ]);
    const out = keepBlanksImagedLike(filled, imaging);
    expect(shape(out.draft)).toEqual([
      ["1", 3, ["1 no fluo2.oib"]],
      ["2", 2, ["2 no fluoro 30.oib"]],
    ]);
    // only a blank's level per slice is subtracted: the 100-slice blank covers the 100-slice stack and the 30-slice ones
    expect(out.notes.at(-1)).toBe("“1” takes 1 no fluo2, which reaches its deepest stack (100 slices); 1 no fluo and 1 no fluo2 30st were set aside.");
    // kept with the condition, to offer back once its short stacks are left out
    expect(out.draft.conditions[0]!.setAside).toEqual([at("1 no fluo"), at("1 no fluo2 30st")]);
    // a file not read leaves the fill as it is
    expect(keepBlanksImagedLike(filled, new Map())).toBe(filled);
  });
});

describe("a blank that reaches no deeper than the deepest blank there is", () => {
  const filled = conditionsFromFolders(listing("/d/short", ["B_1.tif", "B_2.tif", "B_3.tif", "B blank 8st.tif", "B blank 12st.tif"]), []);
  const read = (paths: Record<string, number>) => new Map(Object.entries(paths).map(([n, slices]) => [`/d/short/${n}.tif`, { slices, yx: [64, 64] as const }] as const));

  it("is not said to reach the deepest stack, but to be the deepest blank (r33 real-data E-3)", () => {
    const out = keepBlanksImagedLike(filled, read({ B_1: 8, B_2: 8, B_3: 20, "B blank 8st": 8, "B blank 12st": 12 }));
    expect(out.notes.at(-1)).toBe("“short” takes B blank 12st, which is the deepest blank (12 slices), shallower than its deepest stack (20 slices); B blank 8st was set aside.");
  });

  it("still says it reaches the deepest stack when a blank does", () => {
    const out = keepBlanksImagedLike(filled, read({ B_1: 8, B_2: 8, B_3: 12, "B blank 8st": 8, "B blank 12st": 12 }));
    expect(out.notes.at(-1)).toBe("“short” takes B blank 12st, which reaches its deepest stack (12 slices); B blank 8st was set aside.");
  });
});

describe("blanks moving with their stacks", () => {
  it("takes the blanks named for the moved stacks with them, and leaves unnamed blanks where they are", () => {
    let d = reducer(emptyDraft(), { type: "addCondition", name: "Gels" });
    const gels = d.conditions[0]!.id;
    d = reducer(d, { type: "addStacks", id: gels, paths: ["/Lab Gel deep (1).oib", "/Hydrogel deep (1).oib", "/Hydrogel deep (2).oib"] });
    for (const b of ["/Lab Gel no fluo.oib", "/Hydrogel no fluo.oib", "/blank.oib"]) d = reducer(d, { type: "addBlank", id: gels, path: b });
    d = reducer(d, { type: "addCondition", name: "Hydrogel" });
    const ids = flatStacks(d).flatMap(({ stack }) => (stack.path.startsWith("/Hydrogel") ? [stack.id] : []));
    const next = reducer(d, { type: "moveStacks", stackIds: ids, to: d.conditions[1]!.id, index: 0 });
    expect(next.conditions.map((c) => c.blanks)).toEqual([
      ["/blank.oib", "/Lab Gel no fluo.oib"],
      ["/blank.oib", "/Hydrogel no fluo.oib"],
    ]);
  });

  it("leaves the blanks as they were when no blank names the stacks", () => {
    let d = reducer(emptyDraft(), { type: "addCondition", name: "A" });
    d = reducer(d, { type: "addCondition", name: "B" });
    d = reducer(d, { type: "addStacks", id: d.conditions[0]!.id, paths: ["/4h_1.oib", "/4h_2.oib"] });
    d = reducer(d, { type: "addBlank", id: d.conditions[0]!.id, path: "/Lab Gel no fluo.oib" });
    const moved = reducer(d, { type: "moveStacks", stackIds: [d.conditions[0]!.stacks[0]!.id], to: d.conditions[1]!.id, index: 0 });
    expect(moved.conditions.map((c) => c.blanks)).toEqual([["/Lab Gel no fluo.oib"], []]);
  });
});

describe("a folder of blanks beside the condition folders (r33 real-data N2)", () => {
  const entry = (path: string, name: string, kind: Entry["kind"]): Entry => ({ name, path: `${path}/${name}`, kind, size: null, modified: 0, format: null, reader_missing: null });
  const root = (): { root: Listing; subs: Listing[] } => ({
    root: { path: "/d/perCond", parent: null, entries: ["4h", "72 h", "blanks"].map((n) => entry("/d/perCond", n, "folder")) },
    subs: [
      { path: "/d/perCond/4h", parent: null, entries: ["4h_1.tif", "4h_2.tif"].map((n) => entry("/d/perCond/4h", n, "volume")) },
      { path: "/d/perCond/72 h", parent: null, entries: ["72 h (1).tif", "72 h (2).tif"].map((n) => entry("/d/perCond/72 h", n, "volume")) },
      { path: "/d/perCond/blanks", parent: null, entries: ["no fluoro (1).tif", "no fluoro (2).tif"].map((n) => entry("/d/perCond/blanks", n, "volume")) },
    ],
  });

  it("is the blanks of every condition, not a condition", () => {
    const { root: r, subs } = root();
    const out = conditionsFromFolders(r, subs);
    expect(shape(out.draft)).toEqual([
      ["4h", 2, ["no fluoro (1).tif", "no fluoro (2).tif"]],
      ["72 h", 2, ["no fluoro (1).tif", "no fluoro (2).tif"]],
    ]);
    expect(out.notes.join("\n")).toContain("blanks holds only files named like blanks, so they are the blanks of every condition.");
  });

  it("stays a condition for an analysis without blanks, where its files are samples", () => {
    const { root: r, subs } = root();
    expect(conditionsFromFolders(r, subs, "auto", false, false).draft.conditions.map((c) => c.name)).toEqual(["blanks", "4h", "72 h"]);
  });
});

// r35 synthetic N48: Explore offered only the blanks of the stack's own folder, a fill the sibling folder's too
describe("the blank files of a folder beside the condition folders", () => {
  const folder = (path: string): Entry => ({ name: path.split("/").pop()!, path, kind: "folder", size: null, modified: 0, format: null, reader_missing: null });
  const root: Listing = { path: "/d", parent: null, entries: [folder("/d/Ctrl"), folder("/d/Drug"), folder("/d/blanks")] };
  const subs = [listing("/d/Ctrl", ["Ctrl_1.tif", "Ctrl_2.tif"]), listing("/d/Drug", ["Drug_1.tif"]), listing("/d/blanks", ["no fluoro (1).tif", "no fluoro (2).tif", "no fluoro (3).tif"])];

  it("are the ones a fill shares among every condition, and none when no folder holds only blanks", () => {
    expect(blankFolderFiles(root, subs).map((e) => e.name)).toEqual(["no fluoro (1).tif", "no fluoro (2).tif", "no fluoro (3).tif"]);
    expect(blankFolderFiles(root, subs.slice(0, 2))).toEqual([]);
  });
});
