import { describe, expect, it } from "vitest";
import { orientedNote } from "./TablesTab";
import { columnLabel } from "@/lib/columnLabel";

describe("one naming for every comparisons table (r14 walk-2 L-g)", () => {
  it("names the quant commands' condition_a/b as a depth run's group_a/b, beside n (first)/n (second)", () => {
    expect(["condition_a", "condition_b", "n_a", "n_b"].map((c) => columnLabel(c, "quant3d"))).toEqual(["First condition", "Second condition", "n (first)", "n (second)"]);
    expect(["group_a", "group_b"].map((c) => columnLabel(c, "depth"))).toEqual(["First condition", "Second condition"]);
  });
});

describe("the note under a table whose rows read as the board does (r14 walk-2 L-g)", () => {
  it("says of how many rows", () => {
    expect(orientedNote(240, 280)).toMatch(/^240 of 280 rows read as the board does/);
    expect(orientedNote(1, 5)).toMatch(/^1 of 5 rows read as/);
  });

  it("says no 'of' when every row is turned", () => {
    expect(orientedNote(12, 12)).toMatch(/^12 rows read as/);
    expect(orientedNote(1)).toMatch(/^1 row reads as/);
  });
});
