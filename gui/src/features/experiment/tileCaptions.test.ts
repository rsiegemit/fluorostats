import { describe, expect, it } from "vitest";
import { ownNames, tileCaptions } from "./tileCaptions";

// Regression (r14 paper L18): full tiles cut long names to their shared start ("Dext…deep", "Dextra…(1)")
describe("a condition's tile captions", () => {
  it("keep what tells the names apart when they cannot be shown whole", () => {
    const names = ["Dextran 2000 kDa (1)", "Dextran 2000 kDa deep", "Dextran 2000 kDa (2)"];
    expect(tileCaptions(names, null, false)).toEqual(["kDa (1)", "deep", "kDa (2)"]);
  });

  it("keep the distinguishing word in every row by one rule, with no ellipsis mid-name (r15 paper L18)", () => {
    expect(tileCaptions(["Dextra", "Dextran deep (1)", "Dextran deep (2)"], null, false)).toEqual(["Dextra", "deep (1)", "deep (2)"]);
    expect(tileCaptions(["Dextran", "Dextran deep", "Dextran deep2 (1)", "Dextran deep2 (2)"], null, false)).toEqual(["Dextran", "deep", "deep2 (1)", "deep2 (2)"]);
  });

  it("show names that fit whole, shared words and all", () => {
    expect(tileCaptions(["Gel 1", "Gel 2"], null, false)).toEqual(["Gel 1", "Gel 2"]);
  });

  it("keep a nested layout's replicate and date apart, never 1… on two tiles (r15 ood L12)", () => {
    const names = ["replicate 1 2024-01-15 field_01", "replicate 1 2024-02-20 field_01", "replicate 2 2024-01-15 field_01", "replicate 2 2024-02-20 field_01"];
    expect(tileCaptions(names, null, false)).toEqual(["1 2024-01-15", "1 2024-02-20", "2 2024-01-15", "2 2024-02-20"]);
    const compact = tileCaptions(names, null, true);
    expect(new Set(compact).size).toBe(4);
    // names alike but for their end keep it
    expect(tileCaptions(["a very long sample name 1", "a very long sample name 2"], null, false).every((c) => /[12]$/.test(c))).toBe(true);
  });

  it("still cut a name that stays too long apart from its neighbours", () => {
    const shown = tileCaptions(["sample one very long name a", "sample two very long name b"], null, false);
    expect(shown.every((c) => c.length <= 14)).toBe(true);
    expect(new Set(shown).size).toBe(2);
  });
});

describe("a condition's stack names without the condition's (design r3 R3-12)", () => {
  it("drop the condition's name only where two or more stacks stay apart, so a lone stack keeps its whole name", () => {
    expect(ownNames(["HT29_1024x_Speed400_Crop_3.tif"], "HT29")).toEqual(["HT29_1024x_Speed400_Crop_3.tif"]);
    expect(ownNames(["4h_1", "4h_2"], "4h")).toEqual(["1", "2"]);
    // what is left must still tell them apart
    expect(ownNames(["Gel (1)", "Gel_1"], "Gel")).toEqual(["Gel (1)", "Gel_1"]);
  });
});
