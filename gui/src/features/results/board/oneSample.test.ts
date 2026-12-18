import { describe, expect, it } from "vitest";
import type { MetricSpec, StripGroup } from "../summaryModel";
import { oneSampleRows, oneSampleEach, oneSampleRun } from "./oneSample";

const g = (name: string, values: number[], over: Partial<StripGroup> = {}): StripGroup => ({
  name,
  series: 0,
  points: values.map((value, i) => ({ label: `${name} stack ${i + 1}`, value, aux: false })),
  mean: values.length ? values.reduce((a, v) => a + v, 0) / values.length : null,
  n: values.length,
  nPrimary: values.length,
  nAux: 0,
  missing: 0,
  ...over,
});

const pieces: MetricSpec = { column: "n_components", label: "Separate pieces", unit: "", format: "number", help: "" };
const euler: MetricSpec = { column: "euler", label: "Euler characteristic", unit: "", format: "number", help: "" };

describe("a run whose every condition has one sample (r9 paper supp 7)", () => {
  it("is told apart from a run with something to test", () => {
    expect(oneSampleEach([g("Gyroid", [3]), g("Diamond", [5]), g("Primitive", [1])])).toBe(true);
    expect(oneSampleEach([g("Gyroid", [3]), g("Diamond", [5, 6])])).toBe(false);
    // one condition alone is no comparison; a condition with no sample at all does not count
    expect(oneSampleEach([g("Gyroid", [3])])).toBe(false);
    expect(oneSampleEach([g("Gyroid", [3]), g("Diamond", [4]), g("Empty", [], { nPrimary: 0 })])).toBe(true);
  });

  it("lists each condition's one sample with every measure's value side by side, a value it lacks as missing", () => {
    const groupsOf = (column: string) => (column === "n_components" ? [g("Gyroid", [1]), g("Diamond", [4])] : [g("Gyroid", [-2]), g("Diamond", [], { nPrimary: 1, missing: 1 })]);
    expect(oneSampleRows([pieces, euler], groupsOf)).toEqual([
      { condition: "Gyroid", sample: "Gyroid stack 1", values: [1, -2] },
      { condition: "Diamond", sample: "Diamond stack 1", values: [4, null] },
    ]);
  });
});

describe("a run of one sample per condition, one condition alone included (design r3 R3-5)", () => {
  it("is told apart, so its values are a table, never a chart of one dot per measure", () => {
    expect(oneSampleRun([g("HT29", [0.3])])).toBe(true);
    expect(oneSampleRun([g("Gyroid", [3]), g("Diamond", [5])])).toBe(true);
    expect(oneSampleRun([g("HT29", [0.3, 0.4])])).toBe(false);
    expect(oneSampleRun([g("Empty", [], { nPrimary: 0 })])).toBe(false);
  });
});

describe("the views a one-sample run offers (design r4 R4-2)", () => {
  it("knows one sample each, one condition alone, and how many samples a scatter would have", async () => {
    const { oneSampleDesign } = await import("../SummaryTab");
    const of = (groups: StripGroup[]) => oneSampleDesign({ groupsOf: () => groups, spec: { labelColumn: "label" } as never });
    expect(of([g("HT29", [0.3])])).toEqual({ single: true, alone: true, samples: 1 });
    expect(of([g("A", [1]), g("B", [2])])).toEqual({ single: true, alone: false, samples: 2 });
    expect(of([g("A", [1, 2]), g("B", [2])])).toEqual({ single: false, alone: false, samples: 3 });
  });
});
