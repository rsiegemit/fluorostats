import { describe, expect, it } from "vitest";
import type { Contrast, MetricSpec, StripGroup } from "../summaryModel";
import { parseContrasts } from "../summaryModel";
import { captionLine, findingLead, gist, strongestMeasures } from "./findings";

describe("Strongest first ranks the main family first (lead decision 1, paper M1)", () => {
  it("puts a clearer switched-on measure after every main measure", () => {
    const at = (metricName: string, q: number, family: string): Contrast => ({ metric: metricName, window: "", a: "A", b: "B", nA: 4, nB: 4, p: q, q, delta: 1, test: "", correction: "", reason: "", family });
    const tests = [at("viability", 0.04, ""), at("dead_coverage", 0.0001, "secondary")];
    const order = strongestMeasures([{ column: "dead_coverage" }, { column: "viability" }, { column: "untested" }], (c) => tests.filter((t) => t.metric === c));
    expect(order.map((m) => m.column)).toEqual(["viability", "dead_coverage", "untested"]);
  });
});
import { familyOf } from "./words";

const metric: MetricSpec = { column: "dead_coverage", label: "Dead coverage", format: "percent", help: "" };

const group = (name: string, values: number[]): StripGroup => ({
  name,
  series: 0,
  points: values.map((value, i) => ({ label: `${name} ${i + 1}`, value, aux: false })),
  mean: values.reduce((a, v) => a + v, 0) / values.length,
  n: values.length,
  nPrimary: values.length,
  nAux: 0,
  missing: 0,
});

const row = (metricName: string, q: number, family: string): Contrast => ({ metric: metricName, window: "", a: "Sample A", b: "Sample B", nA: 4, nB: 4, p: q / 2, q, delta: 1, test: "Mann-Whitney U, two-sided", correction: "BH", reason: "", family });

describe("a measure switched on for the run, tested in the secondary family (wave 12 D1)", () => {
  const groups = [group("Sample A", [0.4, 0.5, 0.6, 0.7]), group("Sample B", [0.1, 0.12, 0.14, 0.16])];
  const tests = [row("viability", 0.03, ""), row("live_coverage", 0.03, ""), row("dead_coverage", 0.03, "secondary")];

  it("reads the run's family column", () => {
    const parsed = parseContrasts({ columns: ["metric", "group_a", "group_b", "p", "q", "family"], rows: [["dead_coverage", "Sample A", "Sample B", 0.01, 0.03, "secondary"]], truncated: false });
    expect(parsed[0]!.family).toBe("secondary");
  });

  it("is labelled tested separately on its panel, never Not tested", () => {
    const caption = captionLine([tests[2]!], groups, ["Viability", "Live coverage"], metric.label);
    expect(caption).toMatch(/^Tested separately · Sample A vs Sample B/);
    expect(caption).not.toMatch(/Not tested/);
    expect(findingLead(metric, groups, [tests[2]!])).toMatch(/tested separately$/);
  });

  it("is corrected within its own family, apart from the main measures", () => {
    expect(familyOf(tests, "dead_coverage").n).toBe(1);
    expect(familyOf(tests, "viability").n).toBe(2);
  });

  it("says a censored measure whose test across conditions was refused by its pair's verdict and who is censored (ud N17, r15 ood N13)", () => {
    const censored = { ...group("Sample C", []), nPrimary: 3, censoredAbove: 3, censorBound: 475 };
    expect(gist([...groups, censored], [row("lambda_um", 0.4, "")])).toBe("No clear difference; Sample C censored");
    expect(gist(groups, [row("lambda_um", 0.4, "")])).toBe("No clear difference");
  });

  it("leaves a main-family caption unlabelled", () => {
    expect(captionLine([tests[0]!], groups)).toMatch(/^Sample A vs Sample B/);
  });
});
