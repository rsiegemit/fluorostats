import { describe, expect, it } from "vitest";
import { blankNotes, type ConditionStacks, type Imaged } from "./stackChecks";

const imaged = (name: string, slices: number, yx: number, zStep = 1.6): Imaged => ({ name, slices, zStep, yx: [yx, yx] });
const primary = (name: string, slices: number, yx: number) => ({ ...imaged(name, slices, yx), role: "primary" as const });
const extra = (name: string, slices: number, yx: number) => ({ ...imaged(name, slices, yx), role: "aux" as const });

describe("what a depth run will say of its blanks", () => {
  it("names the extra fields of another size, not the primaries, in the extrusion layout (100-slice blank and primaries, 30-slice 1024² extra fields)", () => {
    const gelma: ConditionStacks = {
      name: "GelMA",
      stacks: [primary("deep 1", 100, 512), primary("deep 2", 100, 512), extra("1_1", 30, 1024), extra("1_2", 30, 1024), extra("1_3", 30, 1024)],
      blanks: [imaged("1 no fluo2.oib", 100, 512)],
    };
    expect(blankNotes([gelma])).toEqual([
      "The blank 1 no fluo2.oib of GelMA is 512 × 512 pixels, unlike its 3 extra fields (1024 × 1024 pixels). Only its level in each slice is subtracted, so the run uses it and says so.",
    ]);
  });

  it("says a blank ends above its stacks, by role with their slice counts", () => {
    const c: ConditionStacks = {
      name: "Lab Gel",
      stacks: [primary("a", 100, 64), primary("b", 100, 64), extra("c", 100, 64)],
      blanks: [imaged("Lab Gel blank 30.tif", 30, 64), imaged("Lab Gel blank.tif", 100, 64)],
    };
    expect(blankNotes([c])).toEqual([
      "The blank Lab Gel blank 30.tif of Lab Gel has 30 slices, fewer than its 2 primaries (100 slices) and its extra field (100 slices). Below its last slice, that slice's level will be subtracted; a blank imaged as deep as its stacks measures the background there.",
    ]);
  });

  it("compares depth in µm, as the run does: a blank with fewer but coarser slices reaches as deep", () => {
    const c: ConditionStacks = { name: "A", stacks: [primary("a", 101, 64)], blanks: [{ ...imaged("b.tif", 51, 64), zStep: 3.2 }] };
    expect(blankNotes([c])).toEqual([]);
  });

  it("say nothing before the stacks are read, or without a blank", () => {
    expect(blankNotes([{ name: "A", stacks: [], blanks: [imaged("b.tif", 30, 64)] }])).toEqual([]);
    expect(blankNotes([{ name: "A", stacks: [primary("a", 100, 64)], blanks: [] }])).toEqual([]);
  });
});
