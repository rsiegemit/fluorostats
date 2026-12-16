import { describe, expect, it } from "vitest";
import type { Contrast, MetricSpec } from "../summaryModel";
import { countedOffBoard } from "./useBoard";
import { SECONDARY } from "./words";

const m = (column: string) => ({ column, label: column }) as MetricSpec;
const table = { columns: ["condition", "a", "b", "c", "d", "e"], rows: [] };
const test = (metric: string, family = "") => ({ metric, window: null, family, q: 0.3 }) as unknown as Contrast;

describe("the measures the headline counts are all on the board (r13 walk-4 N2)", () => {
  const all = ["a", "b", "c", "d", "e"].map(m);
  const q: Record<string, number> = { a: 0.001, b: 0.01, c: 0.2, d: 0.004, e: 0.02 };

  it("adds each main measure clear across all conditions that the usual set leaves off, and nothing else", () => {
    const shown = [m("a"), m("c")];
    const tests = ["a", "b", "c", "d"].map((c) => test(c)).concat(test("e", SECONDARY));
    expect(countedOffBoard(all, shown, tests, table, (c) => q[c] ?? null).map((x) => x.column)).toEqual(["b", "d"]);
  });

  it("adds none when no test across all conditions ran", () => {
    expect(countedOffBoard(all, [], [], table, () => null)).toEqual([]);
  });
});
