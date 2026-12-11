import { describe, expect, it } from "vitest";
import type { Analysis, Param, Sweep } from "@/api/types";
import { CATALOG as catalog } from "@/test/catalog";
import { bestScore, listValues, nameOf, parseValues, partialTrend, unchangedBySetting, progressText, readings, scoringText, settingValue, sweepable, SWEEP_CAVEAT, valueText, verdict } from "./sweepModel";

const order = ["Gel", "Low 0.5%", "Mid 1%", "High 1.5%"];

/** A sweep of three values; `means` per value lists each condition's mean in `order`; every pair's test at a value has q `q[value]`
    (0.01 unless given), each trend's q is its p, and `censored` counts the values beyond the depths sampled per value and condition. */
function sweep(
  means: Record<number, number[]>,
  rho: Record<number, [number, number]>,
  statuses: string[] = ["succeeded", "succeeded", "succeeded"],
  q: Record<number, number> = {},
  censored: Record<number, number[]> = {},
): Sweep {
  const values = Object.keys(means).map(Number).sort((a, b) => a - b);
  const pairs = order.flatMap((a, i) => order.slice(i + 1).map((b) => [a, b] as const));
  return {
    tool: "domains",
    setting: "enrich",
    label: "Brighter than surroundings by",
    unit: "×",
    parent: "/runs/a",
    conditions: order,
    measures: ["volume_fraction"],
    runs: values.map((value, i) => ({ value, path: `/runs/${value}`, job: null, status: statuses[i]!, parent: value === 1.5 })),
    means: values.flatMap((value) => means[value]!.map((mean, i) => ({ value, measure: "volume_fraction", condition: order[i]!, mean, sem: null, n: 3, censored: censored[value]?.[i] ?? 0 }))),
    contrasts: values.flatMap((value) => pairs.map(([a, b]) => ({ value, measure: "volume_fraction", group_a: a, group_b: b, cliffs_delta: 1, p: 0.01, q: q[value] ?? 0.01 }))),
    trends: values.map((value) => ({ value, measure: "volume_fraction", rho: rho[value]![0], p: rho[value]![1], q: rho[value]![1], n: 12 })),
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
      "The conclusion (High 1.5% highest; trend ρ > 0) holds at 1.5 but not at 1.3 and 2: Mid 1% is highest at 1.3; the trend is not clear at 2 (ρ +0.31, q 0.21).",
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
  it("calls a highest mean a conclusion only when the run's own test is clear, as its board does", () => {
    const means = { 1.3: [1, 2, 3, 4], 1.5: [1, 2, 3, 5], 2: [1, 2, 5, 3] };
    const flat: Record<number, [number, number]> = { 1.3: [0.3, 0.2], 1.5: [0.3, 0.2], 2: [0.3, 0.2] };
    const unclear = sweep(means, flat, undefined, { 1.3: 0.2, 1.5: 0.2, 2: 0.2 });
    expect(verdict(readings(unclear, "volume_fraction"), 1.5, true)).toEqual({
      claim: null,
      holds: false,
      sentence: "No difference is clear at this run's own value (q 0.20), so there is no conclusion to test. The highest mean is High 1.5% at 1.3 and 1.5; Mid 1% at 2.",
    });
    const same = sweep({ 1.3: [1, 2, 3, 4], 1.5: [1, 2, 3, 5], 2: [1, 2, 3, 6] }, flat, undefined, { 1.3: 0.2, 1.5: 0.2, 2: 0.2 });
    expect(verdict(readings(same, "volume_fraction"), 1.5, false).sentence).toMatch(/The highest mean stays High 1\.5% at all 3 values\.$/);
    // clear at the run's own value, not at another: the conclusion breaks there
    const fades = sweep(means, flat, undefined, { 1.3: 0.2 });
    expect(verdict(readings({ ...fades, means: fades.means.map((m) => (m.value === 2 ? { ...m, mean: [1, 2, 3, 4][order.indexOf(m.condition)]! } : m)) }, "volume_fraction"), 1.5, false).sentence).toBe(
      "The conclusion (High 1.5% highest) holds at 1.5 and 2 but not at 1.3: the difference is not clear at 1.3 (q 0.20).",
    );
  });
  it("never names a highest condition where values lie beyond the depths sampled", () => {
    const means = { 0.5: [1, 2, 3, 4], 0.7: [1, 2, 3, 5], 0.95: [1, 2, 9, 3] };
    const rho: Record<number, [number, number]> = { 0.5: [0.3, 0.2], 0.7: [0.3, 0.2], 0.95: [0.3, 0.2] };
    const s = sweep(means, rho, undefined, {}, { 0.95: [0, 0, 0, 2] });
    expect(readings(s, "volume_fraction")[2]).toMatchObject({ highest: null, unknown: "censored", censored: 2 });
    expect(verdict(readings(s, "volume_fraction"), 0.7, false).sentence).toBe(
      "The conclusion (High 1.5% highest) holds at 0.5 and 0.7 but not at 0.95: which condition is highest is not known at 0.95 (2 values lie beyond the depths sampled).",
    );
    expect(verdict(readings(s, "volume_fraction"), 0.95, false)).toEqual({
      claim: null,
      holds: false,
      sentence: "There is no conclusion to test at this run's own value: which condition is highest is not known at 0.95 (2 values lie beyond the depths sampled). Compare the AUC, which is not censored.",
    });
    expect(SWEEP_CAVEAT).toMatch(/not independent tests/);
  });
  it("says which runs are still to come or did not finish", () => {
    const means = { 1.3: [1, 2, 3, 4], 1.5: [1, 2, 3, 5], 2: [0, 1, 2, 3] };
    const rho: Record<number, [number, number]> = { 1.3: [0.8, 0.001], 1.5: [0.8, 0.001], 2: [0.8, 0.001] };
    expect(progressText(sweep(means, rho))).toBeNull();
    expect(progressText(sweep(means, rho, ["running", "succeeded", "queued"]))).toBe("1 of 3 runs has finished; the rest appear as they finish.");
    expect(progressText(sweep(means, rho, ["failed", "succeeded", "succeeded"]))).toBe("2 of 3 runs have finished; the run at 1.3 did not finish, so that value is missing.");
    expect(readings({ ...sweep(means, rho), trends: [] }, "volume_fraction")[0]).toMatchObject({ rho: null, p: null });
  });
});

describe("a sweep of choices or folders, and its scores", () => {
  const means = { 0: [1, 2, 3, 4], 1: [1, 2, 3, 5], 2: [0, 1, 2, 3] };
  const rho: Record<number, [number, number]> = { 0: [0.8, 0.001], 1: [0.8, 0.001], 2: [0.8, 0.001] };
  const named = { ...sweep(means, rho), kind: "choice" as const, names: ["Otsu", "Li", "Triangle"] };
  const score = (value: number, mean: number | null, low: number | null = null, high: number | null = null) => ({ value, measure: "f1", mean, ci_low: low, ci_high: high, n: 4 });

  it("offers a choice setting, never the one that regroups the samples, and reads its value", () => {
    const threshold = { name: "threshold", kind: "choice", default: "li" } as Param;
    const names = sweepable({ params: [threshold, { name: "condition_from", kind: "choice" } as Param] } as Analysis).map((p) => p.name);
    expect(names).toEqual(["threshold"]);
    expect(settingValue({ threshold: "otsu" }, threshold)).toBe("otsu");
    expect(settingValue({ threshold: 3 }, threshold)).toBeNull();
  });
  it("names each place by its choice or folder", () => {
    expect(nameOf(named, 1)).toBe("Li");
    expect(nameOf(named, 7)).toBe("7");
    expect(nameOf({ names: [] }, 1.5)).toBe("1.5");
    expect(readings(named, "volume_fraction").map((r) => r.name)).toEqual(["Otsu", "Li", "Triangle"]);
    expect(progressText({ ...named, runs: named.runs.map((r, i) => ({ ...r, status: i === 2 ? "cancelled" : r.status })) })).toBe(
      "2 of 3 runs have finished; the run at Triangle did not finish, so that value is missing.",
    );
  });
  it("says where a score is highest against the run's own value, plainly", () => {
    expect(bestScore({ ...named, scores: [] }, "f1", 1)).toBeNull();
    expect(bestScore({ ...named, scores: [score(0, 0.9, 0.85, 0.95), score(1, 0.7, 0.6, 0.8)] }, "f1", 1)).toBe(
      "Highest at Otsu: 0.90 (95% CI 0.85–0.95); the run's own Li: 0.70 (95% CI 0.60–0.80). Their 95% intervals do not overlap.",
    );
    expect(bestScore({ ...named, scores: [score(0, 0.9), score(1, 0.85)] }, "f1", 1)).toBe("Highest at Otsu: 0.90; the run's own Li: 0.85. Their 95% intervals overlap: these images do not tell the two apart.");
    expect(bestScore({ ...named, scores: [score(0, 0.9), score(1, 0.9)] }, "f1", 1)).toBe("Highest at Otsu and Li: 0.90.");
    expect(bestScore({ ...named, scores: [score(1, 0.9), score(2, 0.5)] }, "f1", 1)).toBe("Highest at Li: 0.90, the run's own value.");
    expect(bestScore({ ...named, scores: [score(0, 0.9), score(2, null)] }, "f1", 1)).toBe("Highest at Otsu: 0.90.");
  });
  it("says while scores are still being computed, and which did not finish", () => {
    const runs = (scores: (string | null)[]) => ({ ...named, runs: named.runs.map((r, i) => ({ ...r, score: scores[i] })) });
    expect(scoringText(runs([null, null, null]))).toBeNull();
    expect(scoringText(runs(["succeeded", "succeeded", "succeeded"]))).toBeNull();
    expect(scoringText(runs(["succeeded", "queued", "failed"]))).toBe("1 of 3 scores are still being computed; the score at Triangle did not finish.");
  });
});

describe("a sweep's trend and the measures it cannot change", () => {
  it("reads no trend where a condition has no value (every λ beyond the stack), as the trend test does", () => {
    const sw = sweep({ 1: [NaN, 2, 3, 4], 1.5: [1, 2, 3, 4] }, { 1: [0.87, 0.0001], 1.5: [0.9, 0.0001] });
    const nan = { ...sw, means: sw.means.map((m) => (Number.isNaN(m.mean) ? { ...m, mean: null } : m)) };
    expect(partialTrend(nan, "volume_fraction", 1)).toBe(true);
    expect(partialTrend(nan, "volume_fraction", 1.5)).toBe(false);
    expect(readings(nan, "volume_fraction")[0]).toMatchObject({ rho: null, trendQ: null });
  });
  it("finds a measure the same at every value in every condition", () => {
    expect(unchangedBySetting(sweep({ 1: [1, 2, 3, 4], 1.5: [1, 2, 3, 4] }, { 1: [1, 0.1], 1.5: [1, 0.1] }), "volume_fraction")).toBe(true);
    expect(unchangedBySetting(sweep({ 1: [1, 2, 3, 4], 1.5: [1, 2, 3, 5] }, { 1: [1, 0.1], 1.5: [1, 0.1] }), "volume_fraction")).toBe(false);
  });
});
