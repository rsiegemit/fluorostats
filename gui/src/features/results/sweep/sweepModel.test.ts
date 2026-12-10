import { describe, expect, it } from "vitest";
import type { Analysis, Param, Sweep } from "@/api/types";
import { CATALOG as catalog } from "@/test/catalog";
import { listValues, parseValues, progressText, readings, settingValue, sweepable, valueText, verdict } from "./sweepModel";

const order = ["Gel", "Low 0.5%", "Mid 1%", "High 1.5%"];

/** A sweep of three values; `means` per value lists each condition's mean in `order`. */
function sweep(means: Record<number, number[]>, rho: Record<number, [number, number]>, statuses: string[] = ["succeeded", "succeeded", "succeeded"]): Sweep {
  const values = Object.keys(means).map(Number).sort((a, b) => a - b);
  return {
    tool: "domains",
    setting: "enrich",
    label: "Brighter than surroundings by",
    unit: "×",
    parent: "/runs/a",
    conditions: order,
    measures: ["volume_fraction"],
    runs: values.map((value, i) => ({ value, path: `/runs/${value}`, job: null, status: statuses[i]!, parent: value === 1.5 })),
    means: values.flatMap((value) => means[value]!.map((mean, i) => ({ value, measure: "volume_fraction", condition: order[i]!, mean, sem: null, n: 3 }))),
    contrasts: [],
    trends: values.map((value) => ({ value, measure: "volume_fraction", rho: rho[value]![0], p: rho[value]![1], n: 12 })),
  };
}

describe("a sweep's values and settings", () => {
  it("reads the values typed, each once, and says why others cannot run", () => {
    expect(parseValues("1.3, 1.5 2.0;1.3")).toEqual({ values: [1.3, 1.5, 2], error: null });
    expect(parseValues("1.3, x").error).toBe("“x” is not a number.");
    expect(parseValues(" ").error).toMatch(/Type the values/);
    expect(parseValues(Array.from({ length: 13 }, (_, i) => i + 1).join(",")).error).toBe("At most 12 values at once.");
  });
  it("writes values as people do", () => {
    expect(valueText(2)).toBe("2");
    expect(valueText(0.30000000000000004)).toBe("0.3");
    expect(listValues([1.3, 1.5, 2])).toBe("1.3, 1.5 and 2");
    expect(listValues([2])).toBe("2");
    expect(listValues([])).toBe("");
  });
  it("offers the number settings of an analysis of conditions, a folder analysis's too, never the job's workers", () => {
    const domains = catalog.find((a) => a.id === "domains") as unknown as Analysis;
    const names = sweepable({ ...domains, params: [...domains.params, { name: "workers", kind: "integer" } as Param, { name: "enrich", kind: "number" } as Param] }).map((p) => p.name);
    expect(names).toContain("enrich");
    expect(names).not.toContain("workers");
    expect(sweepable({ ...domains, input: "folder", params: [{ name: "threshold_scale", kind: "number" } as Param] }).map((p) => p.name)).toEqual(["threshold_scale"]);
    expect(sweepable(undefined)).toEqual([]);
  });
  it("finds a setting's value in the run's manifest, else its default", () => {
    const enrich = { name: "enrich", group: "params", default: 1.5 } as Param;
    expect(settingValue({ params: { enrich: 2 } }, enrich)).toBe(2);
    expect(settingValue({}, enrich)).toBe(1.5);
    expect(settingValue(null, { name: "n_surface", group: null, default: "x" } as Param)).toBeNull();
    expect(settingValue({ n_surface: 3 }, { name: "n_surface", group: null, default: 5 } as Param)).toBe(3);
  });
});

describe("whether a conclusion holds across the sweep", () => {
  it("holds when the same condition is highest and the trend stays clear and of the same sign", () => {
    const s = sweep({ 1.3: [1, 2, 3, 4], 1.5: [1, 2, 3, 5], 2: [0, 1, 2, 3] }, { 1.3: [0.8, 0.001], 1.5: [0.85, 0.0004], 2: [0.7, 0.01] });
    const v = verdict(readings(s, "volume_fraction"), 1.5, true);
    expect(v).toEqual({ claim: "High 1.5% highest; trend ρ > 0", holds: true, sentence: "The conclusion (High 1.5% highest; trend ρ > 0) holds at all 3 values (1.3, 1.5 and 2)." });
    // conditions that are not a series claim no trend
    expect(verdict(readings(s, "volume_fraction"), 1.5, false).claim).toBe("High 1.5% highest");
  });
  it("names the value it breaks at, and how", () => {
    const highest = sweep({ 1.3: [1, 2, 5, 4], 1.5: [1, 2, 3, 5], 2: [0, 1, 2, 3] }, { 1.3: [0.8, 0.001], 1.5: [0.85, 0.0004], 2: [0.31, 0.21] });
    expect(verdict(readings(highest, "volume_fraction"), 1.5, true).sentence).toBe(
      "The conclusion (High 1.5% highest; trend ρ > 0) holds at 1.5 but not at 1.3 and 2: Mid 1% is highest at 1.3; the trend is not clear at 2 (ρ +0.31, p 0.21).",
    );
    const reversed = sweep({ 1.3: [1, 2, 3, 4], 1.5: [1, 2, 3, 5], 2: [5, 2, 1, 6] }, { 1.3: [0.8, 0.001], 1.5: [0.85, 0.0004], 2: [-0.6, 0.02] });
    expect(verdict(readings(reversed, "volume_fraction"), 1.5, true).sentence).toMatch(/the trend reverses at 2 \(ρ −0.60\)$|reverses at 2 \(ρ −0\.60\)\.$/);
    const alone = sweep({ 1.3: [4, 2, 3, 1], 1.5: [1, 2, 3, 5], 2: [5, 1, 1, 1] }, { 1.3: [-0.1, 0.5], 1.5: [0.2, 0.4], 2: [Number.NaN, Number.NaN] });
    expect(verdict(readings(alone, "volume_fraction"), 1.5, true).sentence).toBe(
      "The conclusion (High 1.5% highest) holds at 1.5 but not at 1.3 and 2: Gel is highest at 1.3; Gel is highest at 2.",
    );
  });
  it("tests no conclusion when no one condition is highest at the run's own value", () => {
    const tie = sweep({ 1.3: [1, 1, 1, 1], 1.5: [2, 2, 1, 1], 2: [1, 2, 3, 4] }, { 1.3: [0, 1], 1.5: [0, 1], 2: [0, 1] });
    expect(verdict(readings(tie, "volume_fraction"), 1.5, true)).toMatchObject({ claim: null, holds: false });
    expect(verdict(readings(tie, "volume_fraction"), 9, true).claim).toBeNull();
    const lost = sweep({ 1.3: [1, 1, 1, 1], 1.5: [1, 2, 3, 5], 2: [1, 2, 3, 4] }, { 1.3: [0, 1], 1.5: [0.5, 0.2], 2: [0.5, 0.2] });
    expect(verdict(readings(lost, "volume_fraction"), 1.5, false).sentence).toMatch(/no one condition is highest at 1\.3/);
  });
  it("says which runs are still to come or did not finish", () => {
    const means = { 1.3: [1, 2, 3, 4], 1.5: [1, 2, 3, 5], 2: [0, 1, 2, 3] };
    const rho: Record<number, [number, number]> = { 1.3: [0.8, 0.001], 1.5: [0.8, 0.001], 2: [0.8, 0.001] };
    expect(progressText(sweep(means, rho))).toBeNull();
    expect(progressText(sweep(means, rho, ["running", "succeeded", "queued"]))).toBe("1 of 3 runs have finished; the rest appear as they finish.");
    expect(progressText(sweep(means, rho, ["failed", "succeeded", "succeeded"]))).toBe("2 of 3 runs have finished; the run at 1.3 did not finish, so that value is missing.");
    expect(readings({ ...sweep(means, rho), trends: [] }, "volume_fraction")[0]).toMatchObject({ rho: null, p: null });
  });
});
