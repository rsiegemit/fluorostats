import { describe, expect, it } from "vitest";
import { emptyDraft, reducer, runNotes } from "./model";
import { flatStacks, keyboardMove } from "./stackEdits";
import { slotAt } from "./useTileDrag";
import type { Draft } from "./draft";

/** Two conditions: A with a1 a2 a3, B with b1. */
function draft(): Draft {
  let d = reducer(emptyDraft(), { type: "addCondition", name: "A" });
  d = reducer(d, { type: "addCondition", name: "B" });
  d = reducer(d, { type: "addStacks", id: d.conditions[0]!.id, paths: ["/a1.oib", "/a2.oib", "/a3.oib"] });
  return reducer(d, { type: "addStacks", id: d.conditions[1]!.id, paths: ["/b1.oib"] });
}

const paths = (d: Draft) => d.conditions.map((c) => c.stacks.map((s) => s.path.slice(1, 3)).join(" "));
const id = (d: Draft, name: string) => flatStacks(d).find(({ stack }) => stack.path === `/${name}.oib`)!.stack.id;

describe("moving stacks", () => {
  it("reorders within a condition, counting the slot among the stacks that stay", () => {
    const d = draft();
    const a = d.conditions[0]!.id;
    expect(paths(reducer(d, { type: "moveStacks", stackIds: [id(d, "a3")], to: a, index: 0 }))).toEqual(["a3 a1 a2", "b1"]);
    expect(paths(reducer(d, { type: "moveStacks", stackIds: [id(d, "a1")], to: a, index: 3 }))).toEqual(["a2 a3 a1", "b1"]);
    // dropped just after itself: no move
    expect(paths(reducer(d, { type: "moveStacks", stackIds: [id(d, "a2")], to: a, index: 2 }))).toEqual(["a1 a2 a3", "b1"]);
  });

  it("moves a selection between conditions in on-screen order, and never mutates", () => {
    const d = draft();
    const before = JSON.stringify(d);
    const b = d.conditions[1]!.id;
    const next = reducer(d, { type: "moveStacks", stackIds: [id(d, "a3"), id(d, "a1")], to: b, index: 0 });
    expect(paths(next)).toEqual(["a2", "a1 a3 b1"]);
    expect(JSON.stringify(d)).toBe(before);
    expect(reducer(d, { type: "moveStacks", stackIds: [], to: b, index: 0 })).toBe(d);
    expect(reducer(d, { type: "moveStacks", stackIds: [id(d, "a1")], to: "nope", index: 0 })).toBe(d);
  });

  it("marks several as extra fields (clearing suggestions) and leaves them out", () => {
    const d = draft();
    const ids = [id(d, "a1"), id(d, "b1")];
    const extra = reducer(d, { type: "setRoles", stackIds: ids, role: "aux" });
    expect(flatStacks(extra).map(({ stack }) => stack.role)).toEqual(["aux", "primary", "primary", "aux"]);
    expect(paths(reducer(d, { type: "removeStacks", stackIds: ids }))).toEqual(["a2 a3", ""]);
  });
});

describe("what the run records about its stacks", () => {
  it("keeps the stacks left out, and the possible extra fields still counted as samples, for the run's record", () => {
    let d = draft();
    d = reducer(d, { type: "removeStacks", stackIds: [id(d, "a2")] });
    d = reducer(d, { type: "removeStacks", stackIds: [id(d, "b1")] });
    expect(d.leftOut).toEqual(["/a2.oib", "/b1.oib"]);
    const flagged = { ...d, conditions: d.conditions.map((c) => ({ ...c, stacks: c.stacks.map((s) => (s.path === "/a3.oib" ? { ...s, suggestion: "second field of a1?" } : s)) })) };
    const byYou = { "/a2.oib": "left out by you", "/b1.oib": "left out by you" };
    expect(runNotes(flagged)).toEqual({ flagged: ["a3"], left_out: ["/a2.oib", "/b1.oib"], skipped: [], left_out_why: byYou });
    // left out because it cannot be read: recorded as skipped too (the run is then incomplete), never a choice
    expect(runNotes(flagged, ["/b1.oib", "/elsewhere.oib"]).skipped).toEqual(["/b1.oib"]);
    expect(runNotes(flagged, ["/b1.oib"]).left_out_why).toEqual({ ...byYou, "/b1.oib": "could not be read or measured" });
    // a file left out for being in no condition is not skipped as unreadable, even when it could not be read either
    const stray: Draft = { ...flagged, leftOutWhy: { "/b1.oib": "beside the condition folders, so in no condition" } };
    expect(runNotes(stray, ["/b1.oib"]).skipped).toEqual([]);
    const unread: Draft = { ...flagged, leftOutWhy: { "/b1.oib": "could not be read: not a TIFF file" } };
    expect(runNotes(unread, ["/b1.oib"]).skipped).toEqual(["/b1.oib"]);
    // a suggestion the user accepted is an extra field, not a flagged sample
    const accepted = reducer(flagged, { type: "setRoles", stackIds: [id(flagged, "a3")], role: "aux" });
    expect(runNotes(accepted).flagged).toEqual([]);
    // the folder it was filled from names the run's dataset (r15 Live/Dead R15-11)
    expect(runNotes({ ...accepted, folder: "/data/one" }).dataset).toBe("/data/one");
    expect(runNotes(emptyDraft())).toEqual({ flagged: [], left_out: [], skipped: [], left_out_why: {} });
  });

  it("keeps why each stack was left out, by the step that left it out", () => {
    let d = draft();
    d = reducer(d, { type: "removeStacks", stackIds: [id(d, "a2"), id(d, "b1")], why: { [id(d, "a2")]: "could not be read: not a TIFF file", [id(d, "b1")]: "no live or dead dye in its channel names" } });
    d = reducer(d, { type: "removeStacks", stackIds: [id(d, "a3")] });
    expect(runNotes(d, ["/a2.oib"]).left_out_why).toEqual({
      "/a2.oib": "could not be read: not a TIFF file", // its own reason, more than "could not be read or measured"
      "/b1.oib": "no live or dead dye in its channel names",
      "/a3.oib": "left out by you",
    });
    // put back and left out again by hand: the earlier reason goes
    d = reducer(d, { type: "restoreStack", path: "/b1.oib" });
    d = reducer(d, { type: "removeStacks", stackIds: [id(d, "b1")] });
    expect(runNotes(d).left_out_why["/b1.oib"]).toBe("left out by you");
  });
});

describe("the keyboard path for drag reorder", () => {
  it("moves a stack left and right within its condition, stopping at the ends", () => {
    const d = draft();
    const left = keyboardMove(d, id(d, "a2"), "ArrowLeft")!;
    expect(paths(reducer(d, left))).toEqual(["a2 a1 a3", "b1"]);
    const right = keyboardMove(d, id(d, "a2"), "ArrowRight")!;
    expect(paths(reducer(d, right))).toEqual(["a1 a3 a2", "b1"]);
    expect(keyboardMove(d, id(d, "a1"), "ArrowLeft")).toBeNull();
    expect(keyboardMove(d, id(d, "a3"), "ArrowRight")).toBeNull();
  });

  it("moves a stack to the start of the next condition or the end of the previous one", () => {
    const d = draft();
    expect(paths(reducer(d, keyboardMove(d, id(d, "a2"), "ArrowDown")!))).toEqual(["a1 a3", "a2 b1"]);
    expect(paths(reducer(d, keyboardMove(d, id(d, "b1"), "ArrowUp")!))).toEqual(["a1 a2 a3 b1", ""]);
    expect(keyboardMove(d, id(d, "a1"), "ArrowUp")).toBeNull();
    expect(keyboardMove(d, id(d, "b1"), "ArrowDown")).toBeNull();
    expect(keyboardMove(d, id(d, "a1"), "Enter")).toBeNull();
    expect(keyboardMove(d, "nope", "ArrowLeft")).toBeNull();
  });
});

describe("where a drop lands", () => {
  const rect = (left: number, top: number) => ({ left, top, width: 96, height: 120, right: left + 96, bottom: top + 120 }) as DOMRect;
  // two rows of two tiles
  const tiles = [rect(0, 0), rect(112, 0), rect(0, 132), rect(112, 132)];

  it("is before the first tile whose middle is right of the pointer, row by row", () => {
    expect(slotAt(tiles, 10, 50)).toBe(0);
    expect(slotAt(tiles, 60, 50)).toBe(1);
    expect(slotAt(tiles, 300, 50)).toBe(2); // past the end of the first row
    expect(slotAt(tiles, 130, 200)).toBe(3);
    expect(slotAt(tiles, 300, 200)).toBe(4);
    expect(slotAt([], 0, 0)).toBe(0);
  });
});
