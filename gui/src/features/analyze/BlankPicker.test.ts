import { describe, expect, it } from "vitest";
import type { Entry } from "@/api/types";
import { blankHelp } from "./BlankPicker";
import { blankGroups } from "./blank";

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
    expect(blankGroups([vol("deep2 (2).oib"), vol("Hybrid.oib"), vol("deep.oib"), vol("deep2 (1).oib")], "/d/x").others.map((e) => e.name)).toEqual([
      "deep.oib",
      "deep2 (1).oib",
      "deep2 (2).oib",
      "Hybrid.oib",
    ]);
  });
});

describe("the blank's help", () => {
  it("speaks of a dye only for an analysis that measures one", () => {
    expect(blankHelp(true, true)).toBe("The no-dye stack: its mean intensity is subtracted as background before measuring.");
    expect(blankHelp(false, false)).toBe("The no-signal (background) image. Without one, background light and detector offset count as signal.");
    expect(blankHelp(false, false)).not.toMatch(/dye/);
  });
});
