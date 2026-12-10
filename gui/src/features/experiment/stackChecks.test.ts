import { describe, expect, it } from "vitest";
import { blankSliceNotes } from "./stackChecks";

describe("blanks imaged unlike their stacks", () => {
  it("are said per condition, with both slice counts", () => {
    const notes = blankSliceNotes([
      { name: "Lab Gel", slices: [100, 100, 100], blanks: [{ name: "Lab Gel blank 30.tif", slices: 30 }, { name: "Lab Gel blank.tif", slices: 100 }] },
      { name: "Hybrid", slices: [100, 100], blanks: [{ name: "Hybrid blank.tif", slices: 100 }] },
    ]);
    expect(notes).toEqual(["The blank Lab Gel blank 30.tif of Lab Gel has 30 slices; its stacks have 100. Choose a blank imaged like its stacks."]);
  });

  it("say nothing before the stacks are read, or without a blank", () => {
    expect(blankSliceNotes([{ name: "A", slices: [], blanks: [{ name: "b.tif", slices: 30 }] }])).toEqual([]);
    expect(blankSliceNotes([{ name: "A", slices: [100], blanks: [] }])).toEqual([]);
  });
});
