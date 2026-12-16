// A trend or test set up from the board corrects the run's secondary family apart, as the run did (r13 walk-1 M-c).

import { describe, expect, it } from "vitest";
import type { Contrast, MetricSpec } from "../summaryModel";
import { apart } from "./ResultPanel";

const spec = (column: string) => ({ column }) as MetricSpec;
const test = (family?: string) => ({ family }) as Contrast;

describe("apart", () => {
  it("names the board's measures the run tested in a family of their own", () => {
    const tests: Record<string, Contrast[]> = { main: [test("main")], own: [test("secondary"), test("secondary")], none: [] };
    expect(apart({ all: ["main", "own", "none"].map(spec), testsOf: (c) => tests[c] ?? [] })).toEqual({ secondary: ["own"] });
  });

  it("gives nothing for a run with one family", () => {
    expect(apart({ all: [spec("a")], testsOf: () => [test()] })).toEqual({});
  });
});
