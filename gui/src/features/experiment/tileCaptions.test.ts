import { describe, expect, it } from "vitest";
import { tileCaptions } from "./tileCaptions";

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

  it("still cut a name that stays too long apart from its neighbours", () => {
    const shown = tileCaptions(["sample one very long name a", "sample two very long name b"], null, false);
    expect(shown.every((c) => c.length <= 14)).toBe(true);
    expect(new Set(shown).size).toBe(2);
  });
});
