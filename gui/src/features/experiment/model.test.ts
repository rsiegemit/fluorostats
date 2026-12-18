import { describe, expect, it } from "vitest";
import { CONTROL_SERIES } from "@/lib/color";
import { afterMarking, conditionSummary, countDraft, eachTimePoint, emptyDraft, leftOutHome, reducer, sharedStems, stackLabel } from "./model";
import { missingStacks, sheetSentence, saveWhyNot } from "./ExperimentSheet";
import { runTitle } from "./runProgress";
import { sampleNoun } from "@/lib/sampleNoun";
import type { Draft } from "./draft";

describe("a sample's name follows the analysis (r13 hc L-q)", () => {
  it("counts single 2D images as images, everywhere the experiment counts its samples", () => {
    const noun = sampleNoun({ planes: "2d" });
    expect(sampleNoun({ planes: "3d" })).toBe("stack");
    expect(sampleNoun(undefined)).toBe("stack");
    let d = reducer(emptyDraft(), { type: "addCondition", name: "Dose 0" });
    expect(conditionSummary(d.conditions[0]!, true, { blanks: false, extras: false, noun })).toBe("The control, no images yet");
    d = reducer(d, { type: "addStacks", id: d.conditions[0]!.id, paths: ["/d/img_1.tif", "/d/img_2.tif", "/d/img_3.tif"] });
    expect(conditionSummary(d.conditions[0]!, true, { blanks: false, extras: false, noun })).toBe("The control, 3 images");
    expect(sheetSentence(d, { blanks: false, extras: false, noun })).toMatch(/^3 images, in one condition\./);
    expect(runTitle({ status: "running", done: 1, total: 12 }, 12, noun)).toBe("Measuring 12 images");
  });
});

const withTwo = (): Draft => {
  const d = reducer(emptyDraft(), { type: "addCondition", name: "Gelatin" });
  return reducer(d, { type: "addCondition" });
};

describe("reducer", () => {
  it("adds conditions with fresh names and the next free colour", () => {
    const d = withTwo();
    expect(d.conditions.map((c) => [c.name, c.color])).toEqual([
      ["Gelatin", 0],
      ["Condition 2", 1],
    ]);
    // colours follow run order, as Results and the run's figures draw them: the one left moves up to the first
    const removed = reducer(d, { type: "removeCondition", id: d.conditions[0]!.id });
    expect(removed.conditions[0]!.color).toBe(0);
    const again = reducer(removed, { type: "addCondition" });
    expect(again.conditions.map((c) => c.color)).toEqual([0, 1]);
  });

  it("keeps the control's colour and gives the others the next colours in run order", () => {
    const d = reducer(withTwo(), { type: "addCondition" });
    const [a, b, c] = d.conditions;
    const ctl = reducer(d, { type: "setControl", id: b!.id });
    expect(ctl.conditions.map((x) => x.color)).toEqual([0, CONTROL_SERIES, 1]);
    const moved = reducer(ctl, { type: "moveCondition", id: c!.id, delta: -1 });
    expect(moved.conditions.map((x) => [x.id, x.color])).toEqual([
      [a!.id, 0],
      [c!.id, 1],
      [b!.id, CONTROL_SERIES],
    ]);
  });

  it("puts a left-out stack back in the condition it came from, and keeps listing it until then", () => {
    let d = withTwo();
    const id = d.conditions[1]!.id;
    d = reducer(d, { type: "addStacks", id, paths: ["/x/a.oib", "/x/b.oib"] });
    const gone = d.conditions[1]!.stacks[0]!;
    d = reducer(d, { type: "removeStacks", stackIds: [gone.id] });
    expect(d.leftOut).toEqual(["/x/a.oib"]);
    expect(d.leftOutStacks).toEqual([{ stack: gone, from: id, fromName: "Condition 2" }]);
    d = reducer(d, { type: "restoreStack", path: "/x/a.oib" });
    // in its place by name, never appended after the others
    expect(d.conditions[1]!.stacks.map((s) => s.path)).toEqual(["/x/a.oib", "/x/b.oib"]);
    expect([d.leftOut, d.leftOutStacks]).toEqual([[], []]);
    expect(reducer(d, { type: "restoreStack", path: "/x/none.oib" })).toBe(d);
  });

  it("puts a stack back in its natural place among numbered names", () => {
    let d = withTwo();
    const id = d.conditions[0]!.id;
    const paths = [1, 2, 3, 10].map((n) => `/x/gel 5 days (${n}).tif`);
    d = reducer(d, { type: "addStacks", id, paths });
    d = reducer(d, { type: "removeStacks", stackIds: [d.conditions[0]!.stacks[0]!.id, d.conditions[0]!.stacks[2]!.id] });
    d = reducer(d, { type: "restoreStack", path: paths[2]! });
    d = reducer(d, { type: "restoreStack", path: paths[0]! });
    expect(d.conditions[0]!.stacks.map((s) => s.path)).toEqual(paths);
  });

  it("puts a stack back by its condition's name when the ids changed (a restored draft), else waits for a condition to be chosen", () => {
    let d = withTwo();
    const second = d.conditions[1]!;
    d = reducer(d, { type: "addStacks", id: second.id, paths: ["/x/a.oib"] });
    d = reducer(d, { type: "removeStacks", stackIds: [d.conditions[1]!.stacks[0]!.id] });
    // a restart gives every condition a new id
    const renamed = { ...d, conditions: d.conditions.map((c, i) => ({ ...c, id: `new${i}` })) };
    const back = reducer(renamed, { type: "restoreStack", path: "/x/a.oib" });
    expect(back.conditions.map((c) => c.stacks.map((s) => s.path))).toEqual([[], ["/x/a.oib"]]);
    // neither id nor name: nothing moves until the user says where
    const lost = { ...renamed, conditions: renamed.conditions.map((c) => ({ ...c, name: `${c.name} b` })) };
    expect(leftOutHome(lost, lost.leftOutStacks![0]!)).toBeNull();
    expect(reducer(lost, { type: "restoreStack", path: "/x/a.oib" })).toBe(lost);
    const chosen = reducer(lost, { type: "restoreStack", path: "/x/a.oib", into: "new0" });
    expect(chosen.conditions.map((c) => c.stacks.map((s) => s.path))).toEqual([["/x/a.oib"], []]);
    expect(chosen.leftOutStacks).toEqual([]);
  });

  it("puts a stack back under an id no other stack has, whatever ids a restart gave the rest", () => {
    let d = withTwo();
    const id = d.conditions[0]!.id;
    d = reducer(d, { type: "addStacks", id, paths: Array.from({ length: 13 }, (_, i) => `/x/${i + 1}.oib`) });
    const gone = d.conditions[0]!.stacks[12]!;
    d = reducer(d, { type: "removeStacks", stackIds: [gone.id] });
    // a restart numbers the remaining stacks afresh: one of them now carries the left-out stack's old id
    const restarted = { ...d, conditions: d.conditions.map((c) => ({ ...c, stacks: c.stacks.map((st, i) => (i === 0 ? { ...st, id: gone.id } : st)) })) };
    const back = reducer(restarted, { type: "restoreStack", path: gone.path });
    const ids = back.conditions[0]!.stacks.map((st) => st.id);
    expect(ids).toHaveLength(13);
    expect(new Set(ids).size).toBe(13);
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

  it("places a dragged condition before the row it is dropped on, or at the end", () => {
    const d = reducer(withTwo(), { type: "addCondition", name: "Third" });
    const [a, b, c] = d.conditions.map((x) => x.id);
    const order = (index: number, id: string) => reducer(d, { type: "placeCondition", id, index }).conditions.map((x) => x.id);
    expect(order(0, c!)).toEqual([c, a, b]);
    expect(order(3, a!)).toEqual([b, c, a]);
    expect(order(2, a!)).toEqual([b, a, c]);
    expect(reducer(d, { type: "placeCondition", id: b!, index: 1 })).toBe(d);
    expect(reducer(d, { type: "placeCondition", id: b!, index: 2 })).toBe(d);
    expect(reducer(d, { type: "placeCondition", id: "gone", index: 0 })).toBe(d);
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

  it("takes the blanks offered instead of a condition's own, setting its own aside", () => {
    let d = withTwo();
    const [a, b] = d.conditions.map((c) => c.id) as [string, string];
    d = reducer(d, { type: "addBlank", id: a, path: "/x/short.oib" });
    d = reducer(d, { type: "useBlanks", blanks: { [a]: ["/x/deep.oib"] } });
    expect(d.conditions[0]!).toMatchObject({ blanks: ["/x/deep.oib"], setAside: ["/x/short.oib"] });
    expect(d.conditions[1]!.id).toBe(b);
    expect(d.conditions[1]!.setAside).toBeUndefined();
    // and back again: each set aside once
    d = reducer(d, { type: "useBlanks", blanks: { [a]: ["/x/short.oib"] } });
    expect(d.conditions[0]!).toMatchObject({ blanks: ["/x/short.oib"], setAside: ["/x/deep.oib"] });
  });

  it("gives any condition the colour chosen for it, leaving the others in run order", () => {
    const d = withTwo();
    const [a, b] = d.conditions;
    const ctl = reducer(d, { type: "setControl", id: a!.id });
    const next = reducer(ctl, { type: "setColor", id: a!.id, color: 5 });
    expect(next.conditions.map((c) => c.color)).toEqual([5, 0]);
    expect(next.conditions[1]!.id).toBe(b!.id);
    // another condition's chosen colour is kept (a lab that draws KO in red), marked as chosen for the figures
    const chosen = reducer(next, { type: "setColor", id: b!.id, color: 4 });
    expect(chosen.conditions[1]).toMatchObject({ color: 4, colorChosen: true });
    // and stays when a condition is added before the run
    expect(reducer(chosen, { type: "addCondition", name: "C" }).conditions[1]!.color).toBe(4);
  });

  it("labels default to condition + stem and follow a rename until edited", () => {
    let d = withTwo();
    const id = d.conditions[0]!.id;
    d = reducer(d, { type: "addStacks", id, paths: ["/x/dextran 1.oib", "/x/dextran 2.oib"] });
    const s2 = d.conditions[0]!.stacks[1]!;
    d = reducer(d, { type: "setLabel", id, stackId: s2.id, label: "Best" });
    d = reducer(d, { type: "renameCondition", id, name: "Alginate 1%" });
    const c = d.conditions[0]!;
    // unique stems: the stem alone, whatever the condition is called
    expect(stackLabel(c, c.stacks[0]!, sharedStems(d))).toBe("dextran 1");
    expect(stackLabel(c, c.stacks[1]!, sharedStems(d))).toBe("Best");
  });

  it("labels every stack by its stem alone unless two files in the run share one, then every stack with its condition (r14 walk-1 L-7)", () => {
    let d = withTwo();
    const [a, b] = d.conditions.map((c) => c.id);
    d = reducer(d, { type: "renameCondition", id: a!, name: "Day 1" });
    d = reducer(d, { type: "renameCondition", id: b!, name: "Tag 5 – Gel B, 1 %" });
    d = reducer(d, { type: "addStacks", id: a!, paths: ["/x/d1/Gel B 1 day (1).png", "/x/d1/1.tif", "/x/d1/Ünïcødé, ünd 2.tif", "/x/d1/" + "long".repeat(30) + ".tif"] });
    d = reducer(d, { type: "addStacks", id: b!, paths: ["/x/d5/1.tif", "/x/d5/5.tif", "/x/d5/ÜNÏCØDÉ, ÜND 2.tif"] });
    const shared = sharedStems(d);
    const labels = d.conditions.flatMap((c) => c.stacks.map((s) => stackLabel(c, s, shared)));
    // one rule for all: a stack whose stem no other file has carries its condition too, never some with and some without
    expect(labels).toEqual([
      "Day 1 Gel B 1 day (1)",
      "Day 1 1",
      "Day 1 Ünïcødé, ünd 2",
      `Day 1 ${"long".repeat(30)}`,
      "Tag 5 – Gel B, 1 % 1",
      "Tag 5 – Gel B, 1 % 5",
      "Tag 5 – Gel B, 1 % ÜNÏCØDÉ, ÜND 2",
    ]);
    // unique, also as file names on a case-blind disk
    expect(new Set(labels.map((l) => l.toLowerCase())).size).toBe(labels.length);
    // the same name decomposed (as some disks store it) is the same file name
    const café = reducer(withTwo(), { type: "addCondition", name: "C" });
    const twice = reducer(reducer(café, { type: "addStacks", id: café.conditions[0]!.id, paths: ["/p/Café.tif"] }), { type: "addStacks", id: café.conditions[2]!.id, paths: ["/q/" + "Café".normalize("NFD") + ".tif"] });
    expect(sharedStems(twice)).toEqual(new Set(["café"]));
    // the same file split into time points is one file, not a collision
    const two = withTwo();
    const one = reducer(two, { type: "addStacks", id: two.conditions[0]!.id, paths: ["/x/s.tif"] });
    const split = eachTimePoint(one, { "/x/s.tif": 2 });
    const c = split.conditions[0]!;
    expect(c.stacks.map((s) => stackLabel(c, s, sharedStems(split)))).toEqual(["s t1", "s t2"]);
  });

  it("never repeats the condition when the file is named after it", () => {
    let d = withTwo();
    const id = d.conditions[0]!.id;
    d = reducer(d, { type: "renameCondition", id, name: "Gelatin 1 day" });
    d = reducer(d, { type: "addStacks", id, paths: ["/x/Gelatin 1 day (1).oib", "/x/gelatin 1 day_2.oib", "/x/4h_2.tif"] });
    const c = d.conditions[0]!;
    // the same stems in another condition: each keeps its condition once
    const shared = new Set(["gelatin 1 day (1)", "gelatin 1 day_2", "4h_2"]);
    expect(c.stacks.map((s) => stackLabel(c, s, shared))).toEqual(["Gelatin 1 day (1)", "gelatin 1 day_2", "Gelatin 1 day 4h_2"]);
    const h = { ...c, name: "4h" };
    expect(stackLabel(h, c.stacks[2]!, shared)).toBe("4h_2");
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

  it("never counts a file named like a blank, still to be asked about, as a sample left after marking (r14 walk-1 M-j)", () => {
    let d = withTwo();
    const id = d.conditions[0]!.id;
    d = reducer(d, { type: "addStacks", id, paths: ["/x/s1.oib", "/x/s2.oib", "/x/s3.oib", "/x/s3 extra.oib", "/x/blank.oib"] });
    d = { ...d, conditions: d.conditions.map((c) => (c.id === id ? { ...c, stacks: c.stacks.map((s) => ({ ...s, suggestion: s.path.includes("extra") ? "maybe" : null })) } : c)) };
    expect(afterMarking(d).left).toEqual(["Gelatin with 4 samples"]);
    expect(afterMarking(d, ["/x/blank.oib"])).toEqual({ left: ["Gelatin with 3 samples"], thin: false });
  });
});

describe("summaries", () => {
  it("say how many stacks and extra fields, in sentences", () => {
    let d = withTwo();
    const [a, b] = d.conditions;
    d = reducer(d, { type: "addStacks", id: a!.id, paths: ["/x/1.oib", "/x/2.oib", "/x/3.oib"] });
    d = reducer(d, { type: "setRole", id: a!.id, stackId: d.conditions[0]!.stacks[2]!.id, role: "aux" });
    d = reducer(d, { type: "addStacks", id: b!.id, paths: ["/y/1.oib"] });
    const depth = { blanks: true, extras: true };
    const live = { blanks: false, extras: false };
    expect(conditionSummary(d.conditions[0]!, false, depth)).toBe("2 stacks and an extra field");
    expect(conditionSummary(d.conditions[0]!, true, live)).toBe("The control, 3 stacks");
    expect(conditionSummary(d.conditions[1]!, false, depth)).toBe("1 stack");
    // files named like label images counted as such, never as stacks (r15 quant walk S6)
    const labelled = { ...d.conditions[0]!, stacks: d.conditions[0]!.stacks.map((st, i) => (i === 0 ? { ...st, labels: true } : st)) };
    expect(conditionSummary(labelled, false, live)).toBe("2 stacks and 1 label image");
    expect(conditionSummary({ ...labelled, stacks: labelled.stacks.slice(0, 1) }, false, live)).toBe("1 label image");
    expect(conditionSummary({ ...d.conditions[1]!, stacks: [] }, false, depth)).toBe("No stacks yet");
    expect(conditionSummary({ ...d.conditions[1]!, stacks: [] }, true, depth)).toBe("The control, no stacks yet");
    const two = reducer(d, { type: "setRole", id: a!.id, stackId: d.conditions[0]!.stacks[1]!.id, role: "aux" });
    expect(conditionSummary(two.conditions[0]!, false, depth)).toBe("1 stack and two extra fields");
    const onlyExtra = reducer(d, { type: "setRole", id: b!.id, stackId: d.conditions[1]!.stacks[0]!.id, role: "aux" });
    expect(conditionSummary(onlyExtra.conditions[1]!, false, depth)).toBe("Only an extra field");
  });

  it("counts the conditions that hold a stack, saying the empty ones apart, as the board and the Record count them (r38 real-data N-1)", () => {
    let d: Draft = { ...withTwo(), folder: "/data/Lab Gel Dextran" };
    const [a, b] = d.conditions;
    d = reducer(d, { type: "addStacks", id: a!.id, paths: ["/x/1.oib", "/x/2.oib"] });
    d = reducer(d, { type: "addStacks", id: b!.id, paths: ["/y/1.oib"] });
    const uses = { blanks: false, extras: false };
    d = reducer(d, { type: "removeStacks", stackIds: d.conditions[1]!.stacks.map((st) => st.id) });
    expect(sheetSentence(d, uses)).toMatch(/^2 stacks from Lab Gel Dextran, in one condition, one empty\. One stack is left out/);
  });

  it("say how many of the stacks are missing, so the count is not read as runnable", () => {
    let d: Draft = { ...withTwo(), folder: "/data/Lab Gel Dextran" };
    const [a, b] = d.conditions;
    d = reducer(d, { type: "addStacks", id: a!.id, paths: ["/x/1.oib", "/x/2.oib", "/x/3.oib"] });
    d = reducer(d, { type: "addStacks", id: b!.id, paths: ["/y/1.oib", "/y/2.oib", "/y/3.oib"] });
    const uses = { blanks: false, extras: false };
    expect(sheetSentence(d, uses)).toBe("6 stacks from Lab Gel Dextran, in two conditions.");
    expect(sheetSentence(d, uses, 2)).toBe("6 stacks (2 missing) from Lab Gel Dextran, in two conditions.");
    // files that cannot be read are not counted: the draft passed is the readable one
    expect(sheetSentence(d, uses, 0, 3)).toBe("6 stacks, and 3 files that cannot be read, from Lab Gel Dextran, in two conditions.");
    // files named like blanks, which Run asks about, are not counted as stacks
    const asked = d.conditions.flatMap((c) => c.stacks.slice(0, 1).map((st) => st.path));
    expect(sheetSentence(d, uses, 0, 0, 0, asked)).toBe("4 stacks and 2 files named like blanks from Lab Gel Dextran, in two conditions.");
    expect(sheetSentence(d, uses, 0, 0, 0, asked.slice(0, 1))).toBe("5 stacks and a file named like a blank from Lab Gel Dextran, in two conditions.");
    // label images are ground truth, counted apart from the stacks measured
    const labelled = { ...d, conditions: d.conditions.map((c) => ({ ...c, stacks: c.stacks.map((st, i) => (i === 2 ? { ...st, labels: true } : st)) })) };
    expect(sheetSentence(labelled, uses)).toBe("4 stacks and 2 label images from Lab Gel Dextran, in two conditions.");
    expect(sheetSentence(labelled, uses, 0, 0, 0, asked)).toBe("2 stacks, 2 label images and 2 files named like blanks from Lab Gel Dextran, in two conditions.");
    // extra fields beside files named like blanks: one list, never "… and … and …" (r13 walk-1 L-31)
    const extra = reducer(d, { type: "setRole", id: a!.id, stackId: d.conditions[0]!.stacks[1]!.id, role: "aux" });
    expect(sheetSentence(extra, { blanks: false, extras: true }, 0, 0, 0, asked)).toBe("3 stacks, an extra field and 2 files named like blanks from Lab Gel Dextran, in two conditions.");
    expect(sheetSentence(d, uses, 0, 1)).toBe("6 stacks, and a file that cannot be read, from Lab Gel Dextran, in two conditions.");
    // readable files the analysis cannot measure (a 2D image for a z-stack analysis, a blank image) are said so
    expect(sheetSentence(d, uses, 0, 2, 2)).toBe("6 stacks, and 2 files that cannot be measured, from Lab Gel Dextran, in two conditions.");
    expect(sheetSentence(d, uses, 0, 3, 1)).toBe("6 stacks, and 3 files that cannot be read or measured, from Lab Gel Dextran, in two conditions.");
    const gone = d.conditions[0]!.stacks.slice(0, 2).map((s) => s.id);
    const problems = [
      { text: "", conditionId: a!.id, conditionIds: [a!.id], stackIds: gone, blank: false, missing: ["/x/1.oib", "/x/2.oib"] },
      { text: "", conditionId: a!.id, conditionIds: [a!.id], stackIds: [], blank: true, missing: ["/x/blank.oib"] },
      { text: "", conditionId: b!.id, conditionIds: [b!.id], stackIds: [d.conditions[1]!.stacks[0]!.id], blank: false },
    ];
    // a missing blank is not a stack; a problem that is not about a missing file is not counted
    expect(missingStacks(problems)).toBe(2);
  });
});

describe("the control", () => {
  it("is drawn in the control's grey, and a condition that stops being it gets a colour of its own", () => {
    const d = withTwo();
    const [a, b] = d.conditions;
    const one = reducer(d, { type: "setControl", id: b!.id });
    expect(one.control).toBe(b!.id);
    expect(one.conditions.map((c) => c.color)).toEqual([a!.color, CONTROL_SERIES]);
    const other = reducer(one, { type: "setControl", id: a!.id });
    expect(other.conditions.map((c) => c.color)).toEqual([CONTROL_SERIES, 0]); // the grey frees colour 0
    const none = reducer(other, { type: "setControl", id: null });
    expect(none.control).toBeNull();
    expect(none.conditions[0]!.color).not.toBe(CONTROL_SERIES);
    expect(reducer(none, { type: "setControl", id: "nope" })).toBe(none);
  });

  it("goes with its condition, and new conditions never take its grey", () => {
    let d = withTwo();
    const [a] = d.conditions;
    d = reducer(d, { type: "setControl", id: a!.id });
    d = reducer(d, { type: "removeCondition", id: a!.id });
    expect(d.control).toBeNull();
    for (let i = 0; i < 8; i += 1) d = reducer(d, { type: "addCondition" });
    expect(d.conditions.some((c) => c.color === CONTROL_SERIES)).toBe(false);
  });
});

describe("blanks across conditions", () => {
  const twoWithBlank = () => {
    let d = withTwo();
    for (const c of d.conditions) d = reducer(d, { type: "addBlank", id: c.id, path: "/d/blank.tif" });
    return d;
  };

  it("a new condition takes the blank every condition shares", () => {
    const d = reducer(twoWithBlank(), { type: "addCondition" });
    expect(d.conditions[2]!.blanks).toEqual(["/d/blank.tif"]);
    // with different blanks there is nothing shared to take
    const base = withTwo();
    const mixed = reducer(base, { type: "addBlank", id: base.conditions[0]!.id, path: "/d/a.tif" });
    expect(reducer(mixed, { type: "addCondition" }).conditions[2]!.blanks).toEqual([]);
  });

  it("one condition's blanks can be given to every condition", () => {
    let d = withTwo();
    d = reducer(d, { type: "addBlank", id: d.conditions[0]!.id, path: "/d/blank 1.tif" });
    d = reducer(d, { type: "addStacks", id: d.conditions[1]!.id, paths: ["/d/blank 1.tif", "/d/s.tif"] });
    const all = reducer(d, { type: "blanksToAll", id: d.conditions[0]!.id });
    expect(all.conditions.map((c) => c.blanks)).toEqual([["/d/blank 1.tif"], ["/d/blank 1.tif"]]);
    expect(all.conditions[1]!.stacks.map((st) => st.path)).toEqual(["/d/s.tif"]);
  });

  it("stacks answered as blanks become their own condition's blanks", () => {
    let d = withTwo();
    d = reducer(d, { type: "addStacks", id: d.conditions[0]!.id, paths: ["/d/A/control.oib", "/d/A/s1.oib"] });
    d = reducer(d, { type: "addStacks", id: d.conditions[1]!.id, paths: ["/d/B/s1.oib"] });
    const next = reducer(d, { type: "stacksToBlanks", paths: ["/d/A/control.oib"] });
    expect(next.conditions.map((c) => c.blanks)).toEqual([["/d/A/control.oib"], []]);
    expect(next.conditions.map((c) => c.stacks.map((st) => st.path))).toEqual([["/d/A/s1.oib"], ["/d/B/s1.oib"]]);
    expect(next.conditions[1]).toBe(d.conditions[1]);
  });
});

describe("Save experiment…, dimmed", () => {
  it("says why, and where to run the experiment again", () => {
    const counts = (conditions: number) => ({ conditions, samples: 2, extras: 0, blanks: 0 }) as never;
    expect(saveWhyNot({ counts: counts(2), manifestKind: "depth", analysis: undefined })).toBeNull();
    expect(saveWhyNot({ counts: counts(0), manifestKind: "depth", analysis: undefined })).toBe("Add a condition first: there is nothing to save yet.");
    expect(saveWhyNot({ counts: counts(2), manifestKind: null, analysis: { title: "3D network and coverage" } as never })).toBe(
      "3D network and coverage is not saved as an experiment file. To run it again, open its run in Results and choose Repeat at other values….",
    );
  });
});

describe("files left out because they cannot be read are files, never stacks (r14 walk-1 N-3)", () => {
  it("says so in the conditions' sentence, and stacks left out by choice stay stacks", () => {
    let d = reducer(emptyDraft(), { type: "addCondition", name: "Gel A" });
    const id = d.conditions[0]!.id;
    d = reducer(d, { type: "addStacks", id, paths: ["/d/s1.tif", "/d/s2.tif", "/d/s3.tif", "/d/corrupt.tif", "/d/empty.tif"] });
    const ids = d.conditions[0]!.stacks.slice(3).map((st) => st.id);
    const unreadable = reducer(d, { type: "removeStacks", stackIds: ids, why: Object.fromEntries(ids.map((i) => [i, "could not be read: cut short or damaged"])) });
    expect(sheetSentence(unreadable)).toMatch(/ 2 files are left out, listed below\.$/);
    const chosen = reducer(d, { type: "removeStacks", stackIds: ids });
    expect(sheetSentence(chosen)).toMatch(/ 2 stacks are left out, listed below\.$/);
  });
});
