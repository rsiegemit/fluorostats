import { describe, expect, it } from "vitest";
import { conditionSummary, countDraft, type Draft, emptyDraft, readiness, reducer, stackLabel } from "./model";

const withTwo = (): Draft => {
  const d = reducer(emptyDraft(), { type: "addCondition", name: "GelMA" });
  return reducer(d, { type: "addCondition" });
};

describe("reducer", () => {
  it("adds conditions with fresh names and the next free colour", () => {
    const d = withTwo();
    expect(d.conditions.map((c) => [c.name, c.color])).toEqual([
      ["GelMA", 0],
      ["Condition 2", 1],
    ]);
    const removed = reducer(d, { type: "removeCondition", id: d.conditions[0]!.id });
    const again = reducer(removed, { type: "addCondition" });
    expect(again.conditions[1]!.color).toBe(0);
  });

  it("never mutates the previous draft", () => {
    const d = withTwo();
    const snapshot = JSON.stringify(d);
    reducer(d, { type: "renameCondition", id: d.conditions[0]!.id, name: "X" });
    reducer(d, { type: "addStacks", id: d.conditions[0]!.id, paths: ["/a.tif"] });
    reducer(d, { type: "moveCondition", id: d.conditions[0]!.id, delta: 1 });
    expect(JSON.stringify(d)).toBe(snapshot);
  });

  it("moves conditions within bounds", () => {
    const d = withTwo();
    const [a, b] = d.conditions;
    expect(reducer(d, { type: "moveCondition", id: a!.id, delta: 1 }).conditions.map((c) => c.id)).toEqual([b!.id, a!.id]);
    expect(reducer(d, { type: "moveCondition", id: a!.id, delta: -1 })).toBe(d);
  });

  it("adds stacks once, never a blank as a sample, and a blank removes the sample", () => {
    let d = withTwo();
    const id = d.conditions[0]!.id;
    d = reducer(d, { type: "addStacks", id, paths: ["/x/1.oib", "/x/1.oib", "/x/2.oib"] });
    d = reducer(d, { type: "addStacks", id, paths: ["/x/2.oib"] });
    expect(d.conditions[0]!.stacks.map((s) => s.path)).toEqual(["/x/1.oib", "/x/2.oib"]);
    d = reducer(d, { type: "addBlank", id, path: "/x/2.oib" });
    expect(d.conditions[0]!.blanks).toEqual(["/x/2.oib"]);
    expect(d.conditions[0]!.stacks.map((s) => s.path)).toEqual(["/x/1.oib"]);
    d = reducer(d, { type: "addStacks", id, paths: ["/x/2.oib"] });
    expect(d.conditions[0]!.stacks).toHaveLength(1);
    d = reducer(d, { type: "removeBlank", id, path: "/x/2.oib" });
    expect(d.conditions[0]!.blanks).toEqual([]);
  });

  it("gives a condition the colour chosen for it, leaving the others", () => {
    const d = withTwo();
    const [a, b] = d.conditions;
    const next = reducer(d, { type: "setColor", id: a!.id, color: 5 });
    expect(next.conditions.map((c) => c.color)).toEqual([5, b!.color]);
  });

  it("labels default to condition + stem and follow a rename until edited", () => {
    let d = withTwo();
    const id = d.conditions[0]!.id;
    d = reducer(d, { type: "addStacks", id, paths: ["/x/dextran 1.oib", "/x/dextran 2.oib"] });
    const s2 = d.conditions[0]!.stacks[1]!;
    d = reducer(d, { type: "setLabel", id, stackId: s2.id, label: "Best" });
    d = reducer(d, { type: "renameCondition", id, name: "ALMA 1%" });
    const c = d.conditions[0]!;
    expect(stackLabel(c, c.stacks[0]!)).toBe("ALMA 1% dextran 1");
    expect(stackLabel(c, c.stacks[1]!)).toBe("Best");
  });

  it("accepts every suggestion as extra; a role change or dismissal clears one", () => {
    let d = withTwo();
    const id = d.conditions[0]!.id;
    d = reducer(d, { type: "addStacks", id, paths: ["/x/a.oib", "/x/b.oib"] });
    d = {
      ...d,
      conditions: d.conditions.map((c) => (c.id === id ? { ...c, stacks: c.stacks.map((s) => ({ ...s, suggestion: "maybe" })) } : c)),
    };
    const one = reducer(d, { type: "setRole", id, stackId: d.conditions[0]!.stacks[0]!.id, role: "primary" });
    expect(one.conditions[0]!.stacks.map((s) => [s.role, s.suggestion])).toEqual([
      ["primary", null],
      ["primary", "maybe"],
    ]);
    const all = reducer(one, { type: "acceptSuggestions" });
    expect(all.conditions[0]!.stacks.map((s) => [s.role, s.suggestion])).toEqual([
      ["primary", null],
      ["aux", null],
    ]);
    const dismissed = reducer(one, { type: "dismissSuggestion", id, stackId: one.conditions[0]!.stacks[1]!.id });
    expect(countDraft(dismissed).suggestions).toBe(0);
  });
});

describe("summaries", () => {
  it("states samples, conditions, blanks and extras", () => {
    let d = withTwo();
    const [a, b] = d.conditions;
    d = reducer(d, { type: "addStacks", id: a!.id, paths: ["/x/1.oib", "/x/2.oib", "/x/3.oib"] });
    d = reducer(d, { type: "setRole", id: a!.id, stackId: d.conditions[0]!.stacks[2]!.id, role: "aux" });
    d = reducer(d, { type: "addBlank", id: a!.id, path: "/x/control.oib" });
    d = reducer(d, { type: "addStacks", id: b!.id, paths: ["/y/1.oib"] });
    const depth = { blanks: true, extras: true };
    const live = { blanks: false, extras: false };
    expect(readiness(d, depth)).toBe("3 samples in 2 conditions, 1 blank, 1 extra field");
    expect(readiness(d, live)).toBe("4 samples in 2 conditions");
    expect(conditionSummary(d.conditions[0]!, depth)).toBe("2 samples, 1 extra, blank: control.oib");
    expect(conditionSummary(d.conditions[0]!, live)).toBe("3 samples");
    expect(conditionSummary(d.conditions[1]!, depth)).toBe("1 sample, no blank");
  });
});
