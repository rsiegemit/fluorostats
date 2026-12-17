// The Record says a run counted objects as cli_objects.counts_objects decides it: both are held to
// tests/counts_objects_cases.json (tests/test_cli_objects.py).

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Obj } from "./jsonValues";
import { countsObjects } from "./recordCompute";

interface Cases {
  base: Obj;
  cases: { set: Obj; counts: boolean }[];
}
const shared = JSON.parse(readFileSync(resolve(__dirname, "../../../tests/counts_objects_cases.json"), "utf8")) as Cases;

describe("countsObjects, as the shared cases read it", () => {
  it("counts for Count objects, a split, or a measure that counts", () => {
    expect(shared.cases.length).toBeGreaterThan(10);
    for (const c of shared.cases) expect([c.set, countsObjects({ ...shared.base, ...c.set })]).toEqual([c.set, c.counts]);
  });
  it("reads a record from before seeds, with no split_seeds, as a split by distance", () => {
    const older = Object.fromEntries(Object.entries(shared.base).filter(([k]) => k !== "split_seeds"));
    expect(countsObjects(older)).toBe(false);
  });
});
