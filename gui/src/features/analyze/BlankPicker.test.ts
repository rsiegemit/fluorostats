import { describe, expect, it } from "vitest";
import type { Entry } from "@/api/types";
import { blankHelp } from "./BlankPicker";
import { blankGroups, conditionOf, sharedBlanks } from "./blank";

const vol = (name: string) => ({ name, path: `/d/${name}`, kind: "volume" }) as Entry;

describe("the blank select's choices", () => {
  it("offers the stacks named as blanks first, every other stack after them", () => {
    const entries = [vol("Gel B dye 2.oib"), vol("Gel A dye 1.oib"), vol("Gel A no fluo.oib"), vol("blank 2.tif"), vol("Gel B dye 1.oib")];
    const { blanks, others } = blankGroups(entries, "/d/Gel B dye 1.oib");
    expect(blanks.map((e) => e.name)).toEqual(["blank 2.tif", "Gel A no fluo.oib"]);
    expect(others.map((e) => e.name)).toEqual(["Gel A dye 1.oib", "Gel B dye 2.oib"]);
    // no file named as a blank: every other stack is offered, as before
    expect(blankGroups([vol("s1.tif"), vol("s2.tif")], "/d/s1.tif")).toEqual({ blanks: [], others: [vol("s2.tif")] });
  });
  it("never offers a file no installed reader opens", () => {
    const unread = { ...vol("no fluo.czi"), reader_missing: "pylibCZIrw" } as Entry;
    expect(blankGroups([vol("s1.tif"), unread, vol("s2.tif")], "/d/s1.tif")).toEqual({ blanks: [], others: [vol("s2.tif")] });
  });
});

describe("the blank select never offers a file that cannot be a blank", () => {
  it("leaves out empty files, label images and preview copies, and orders names as they read", () => {
    const empty = { ...vol("zero bytes.tif"), size: 0 } as Entry;
    const labels = { ...vol("s2_labels.tif"), labels: true } as Entry;
    const copy = { ...vol("s2.png"), derived: true } as Entry;
    expect(blankGroups([vol("s1.tif"), empty, labels, copy], "/d/x.tif").others.map((e) => e.name)).toEqual(["s1.tif"]);
    expect(blankGroups([vol("deep2 (2).oib"), vol("Mixed.oib"), vol("deep.oib"), vol("deep2 (1).oib")], "/d/x").others.map((e) => e.name)).toEqual([
      "deep.oib",
      "deep2 (1).oib",
      "deep2 (2).oib",
      "Mixed.oib",
    ]);
  });
});

describe("the blanks Explore averages by default, as the Experiment gives them to a condition (r29 real-data E1)", () => {
  const stack = "/d/12 h (1).oib";
  const imaged = (slices: number, yx: readonly [number, number] = [512, 512]) => ({ slices, yx });
  const entries = [vol("12 h (1).oib"), vol("Matrix  no fluoro (1).oib"), vol("Matrix  no fluoro (2).oib"), vol("Matrix  no fluoro (3).oib"), vol("control.oib")];

  it("is every file named as a blank, in the order the names read, never a lone control or the stack itself", () => {
    expect(sharedBlanks(entries, stack)).toEqual(["/d/Matrix  no fluoro (1).oib", "/d/Matrix  no fluoro (2).oib", "/d/Matrix  no fluoro (3).oib"]);
    expect(sharedBlanks([vol("12 h (1).oib"), vol("control.oib")], stack)).toEqual([]);
  });
  it("keeps only the blanks naming the stack's material, when some do", () => {
    const two = [vol("Alpha dye (1).oib"), vol("Alpha no fluo (1).oib"), vol("Alpha no fluo (2).oib"), vol("Beta no fluo (1).oib")];
    expect(sharedBlanks(two, "/d/Alpha dye (1).oib")).toEqual(["/d/Alpha no fluo (1).oib", "/d/Alpha no fluo (2).oib"]);
  });
  it("sets aside a blank imaged another way when the others are imaged like the stack, as a fill does", () => {
    const imaging = new Map([
      [stack, imaged(30)],
      ["/d/Matrix  no fluoro (1).oib", imaged(30)],
      ["/d/Matrix  no fluoro (2).oib", imaged(30)],
      ["/d/Matrix  no fluoro (3).oib", imaged(100, [1024, 1024])],
    ]);
    expect(sharedBlanks(entries, stack, imaging)).toEqual(["/d/Matrix  no fluoro (1).oib", "/d/Matrix  no fluoro (2).oib"]);
  });
});

// r31 walk E-1: Explore chose the blank for a 30-slice stack by that stack alone, the run by its condition's deepest stack
describe("the blanks of a stack shallower than its condition's others", () => {
  const entries = [vol("Gel_1.oib"), vol("Gel_2.oib"), vol("Gel no fluo.oib"), vol("Gel no fluo 30st.oib")];
  const imaged = (slices: number) => ({ slices, yx: [512, 512] as const });
  const imaging = new Map([
    ["/d/Gel_1.oib", imaged(100)],
    ["/d/Gel_2.oib", imaged(30)],
    ["/d/Gel no fluo.oib", imaged(100)],
    ["/d/Gel no fluo 30st.oib", imaged(30)],
  ]);
  it("are the Experiment's: the blank reaching the condition's deepest stack, not the one of the stack's own depth", () => {
    const condition = conditionOf(entries, "/d/Gel_2.oib");
    expect(condition.stacks).toEqual(["/d/Gel_1.oib", "/d/Gel_2.oib"]);
    expect(sharedBlanks(entries, "/d/Gel_2.oib", imaging, condition)).toEqual(["/d/Gel no fluo.oib"]);
    expect(sharedBlanks(entries, "/d/Gel_2.oib", imaging)).toEqual(["/d/Gel no fluo 30st.oib"]);
  });
  it("are left as named while a stack of the condition is unread, and a stack alone in its folder is its own condition", () => {
    const condition = conditionOf(entries, "/d/Gel_2.oib");
    const unread = new Map([...imaging].filter(([p]) => p !== "/d/Gel_1.oib"));
    expect(sharedBlanks(entries, "/d/Gel_2.oib", unread, condition)).toEqual(["/d/Gel no fluo.oib", "/d/Gel no fluo 30st.oib"]);
    expect(conditionOf([vol("only.oib")], "/d/only.oib")).toEqual({ name: "d", stacks: ["/d/only.oib"] });
    expect(conditionOf([], "/d/only.oib").stacks).toEqual(["/d/only.oib"]);
  });
});

describe("the blank's help", () => {
  it("speaks of a dye only for an analysis that measures one", () => {
    expect(blankHelp(true, true)).toBe("The no-dye stack: its mean intensity is subtracted as background before measuring.");
    expect(blankHelp(false, false)).toBe("The no-signal (background) image. Without one, background light and detector offset count as signal.");
    expect(blankHelp(false, false)).not.toMatch(/dye/);
  });
});
