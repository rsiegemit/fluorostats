import { describe, expect, it } from "vitest";
import { emptyDraft, reducer } from "./model";
import { localProblems, mapProblem, mapProblems } from "./problems";
import type { Draft } from "./draft";

function draft(): Draft {
  let d = reducer(emptyDraft(), { type: "addCondition", name: "A" });
  d = reducer(d, { type: "addCondition", name: "it's B" });
  const a = d.conditions[0]!;
  d = reducer(d, { type: "addStacks", id: a.id, paths: ["/x/a.oib", "/x/b.oib"] });
  return reducer(d, { type: "setLabel", id: a.id, stackId: d.conditions[0]!.stacks[1]!.id, label: "a" });
}

describe("mapProblem", () => {
  const d = draft();
  const [a, b] = d.conditions;

  it("pins a missing stack to its condition and stack", () => {
    const p = mapProblem("group 'A': stack /x/a.oib does not exist", d);
    expect(p.conditionId).toBe(a!.id);
    expect(p.stackIds).toEqual([a!.stacks[0]!.id]);
    expect(p.text).toBe("a is missing (last seen in x). Remove it, or add it again from where it is now.");
  });

  it("pins a missing blank", () => {
    const p = mapProblem("group 'A': background /x/control.oib does not exist", d);
    expect(p).toMatchObject({ conditionId: a!.id, blank: true });
    expect(p.text).toBe("The blank control is missing (last seen in x). Choose the blank again.");
  });

  it("pins a blank the run cannot use to its condition, in words", () => {
    const tail = "; remove it to analyse the condition without a blank, or choose another";
    const zero = mapProblem(`group 'A': blank zero.tif: no slice has a mean > 0 (it is empty or all zero), so there is no background to subtract${tail}`, d);
    expect(zero).toMatchObject({ conditionId: a!.id, blank: true });
    expect(zero.text).toBe("The blank of “A” (zero.tif) is empty or all zero, so there is no background to subtract. Remove it to analyse the condition without a blank, or choose another.");
    const cut = mapProblem(`group 'A': blank cut.tif: the file is truncated or damaged (invalid page offset)${tail}`, d);
    expect(cut).toMatchObject({ conditionId: a!.id, blank: true });
    expect(cut.text).toBe("The blank of “A” (cut.tif) cannot be used: the file is truncated or damaged (invalid page offset). Remove it, or choose another.");
    expect(mapProblem("blank b.tif: not a TIFF file", d).text).toBe("The blank b.tif cannot be used: not a TIFF file. Remove it, or choose another.");
  });

  it("pins duplicate labels to both stacks", () => {
    const p = mapProblem("group 'A': stack label 'a' is used by more than one stack; labels must be unique within a group", d);
    expect(p.stackIds).toEqual(a!.stacks.map((s) => s.id));
    expect(p.text).toMatch(/Two samples are labelled “a”/);
  });

  it("handles names with apostrophes, empty groups, duplicate and missing names", () => {
    expect(mapProblem("group 'it's B' has no stacks", d)).toMatchObject({ conditionId: b!.id, text: expect.stringMatching(/No stacks yet/) });
    expect(mapProblem("group 'it's B': stack /q.oib does not exist", d).conditionId).toBe(b!.id);
    expect(mapProblem("group name 'A' is used by more than one group; names must be unique", d)).toMatchObject({ conditionId: a!.id });
    expect(mapProblem("group 1 has no 'name'", d)).toMatchObject({ conditionId: b!.id, text: "This condition needs a name." });
  });

  it("pins a shared name to every condition that has it", () => {
    const twin = reducer(d, { type: "renameCondition", id: b!.id, name: "A" });
    expect(mapProblem("group name 'A' is used by more than one group; names must be unique", twin).conditionIds).toEqual([a!.id, b!.id]);
  });

  it("rewrites a stack-label problem and passes unknown messages through", () => {
    const p = mapProblem("group 'A': stack 'A b' role must be one of ('primary', 'aux'), got 'bad'", d);
    expect(p.stackIds).toEqual([]);
    expect(p.text).toBe("A b: role must be one of ('primary', 'aux'), got 'bad'");
    // the whole message, its quotes kept, whatever follows the label (r15 Live/Dead R15-3)
    const u = mapProblem("group 'A': stack 'a': unknown field 'time_point' (allowed: label, path, role)", d);
    expect(u.text).toBe("a: unknown field 'time_point' (allowed: label, path, role)");
    expect(u.stackIds).toEqual(a!.stacks.map((s) => s.id));
    const q = mapProblem("group 'A': stack 'a' role must be one of ('primary', 'aux'), got 'bad'", d);
    expect(q.stackIds).toEqual(a!.stacks.map((s) => s.id));
    expect(mapProblem("channel must be an integer", d)).toEqual({ text: "channel must be an integer", conditionId: null, conditionIds: [], stackIds: [], blank: false });
    expect(mapProblem("group 'Z': color 'q' is not a matplotlib colour", d)).toMatchObject({ conditionId: null, text: "Color 'q' is not a matplotlib colour" });
  });

  it("says a depth-range problem in words", () => {
    expect(mapProblem("AUC window 0_100um is given more than once; each window must be distinct", d)).toMatchObject({
      text: "The depth range 0–100 µm is given more than once.",
      conditionId: null,
    });
  });
});

describe("mapProblems", () => {
  it("says a condition's missing files once, not a sentence each, and keeps the other problems", () => {
    const d = draft();
    const [a] = d.conditions;
    const ps = mapProblems(
      [
        "group 'A': stack /d/Gels/A/a.oib does not exist",
        "group 'A': background /d/Gels/A/blank.tif does not exist",
        "group 'A': stack /d/Gels/A/b.oib does not exist",
        "group name 'A' is used by more than one group; names must be unique",
      ],
      d,
    );
    expect(ps).toHaveLength(2);
    expect(ps[0]).toMatchObject({
      conditionId: a!.id,
      blank: true,
      missing: ["/d/Gels/A/a.oib", "/d/Gels/A/blank.tif", "/d/Gels/A/b.oib"],
      text: "3 files are missing: a, blank and b (last seen in Gels › A). Remove them, or add them again from where they are now.",
    });
    expect(ps[1]!.text).toMatch(/^More than one condition/);
  });
});

describe("localProblems", () => {
  it("asks for a condition, then for names", () => {
    expect(mapProblem(localProblems(emptyDraft())[0]!, emptyDraft()).text).toBe("Add at least one condition with stacks.");
    const d = reducer(reducer(emptyDraft(), { type: "addCondition", name: " " }), { type: "addCondition", name: "ok" });
    expect(localProblems(d)).toEqual(["group 0 has no 'name'"]);
  });
});
