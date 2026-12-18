import { describe, expect, it } from "vitest";
import type { Table } from "@/api/types";
import { profileBins, spheroidSeries } from "./spheroidModel";

const COLUMNS = ["file", "condition", "replicate", "profile", "bin", "from", "to", "n_objects", "volume_um3", "density_per_mm3"];
const row = (file: string, condition: string, profile: string, bin: number, density: number | null) => [file, condition, 1, profile, bin, 0, 1, 3, 1e6, density];
const TABLE: Table = {
  columns: COLUMNS,
  truncated: false,
  rows: [
    row("a1.tif", "A", "shell", 1, 100),
    row("a1.tif", "A", "shell", 2, 300),
    row("a2.tif", "A", "shell", 1, 200),
    row("a2.tif", "A", "shell", 2, null),
    row("b1.tif", "B", "shell", 1, 50),
    row("b1.tif", "B", "shell", 2, 70),
    row("a1.tif", "A", "depth", 1, 10),
  ],
};

describe("a spheroid's profiles", () => {
  it("lists each profile's bins in order", () => {
    expect(profileBins(TABLE, "shell")).toEqual([1, 2]);
    expect(profileBins(TABLE, "depth")).toEqual([1]);
  });

  it("charts each condition's mean ± SEM per bin over its files, in the board's order, a bin with no value left out, never 0", () => {
    const [b, a] = spheroidSeries(TABLE, "shell", ["B", "A"]);
    expect(b!.name).toBe("B");
    expect(a!.n).toBe(2);
    expect(a!.points[0]).toMatchObject({ depth: 1, mean: 150 });
    expect(a!.points[0]!.sem).toBeCloseTo(50);
    expect(a!.points[1]).toMatchObject({ depth: 2, mean: 300, sem: null });
    expect(spheroidSeries(TABLE, "depth")[0]!.points).toEqual([{ depth: 1, mean: 10, sem: null }]);
  });

  it("is empty for a table that is not a spheroid profile", () => {
    expect(spheroidSeries({ columns: ["file"], rows: [], truncated: false }, "shell")).toEqual([]);
  });
});
