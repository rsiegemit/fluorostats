import { describe, expect, it } from "vitest";
import type { Analysis, Job, Param, Sweep } from "@/api/types";
import { CATALOG as catalog } from "@/test/catalog";
import { bestScore, finishedText, inSentence, missingRuns, nameOf, parseValues, partialTrend, pText, unchangedBySetting, progressText, readings, runSettings, scoringText, separateNote, settingValue, sweepable, sweepJobs, SWEEP_CAVEAT, TREND_NOTE, spreadOf, sweepSpread, unsharedNotes, untestedText, valueText, verdict, waitingFor, commonVerdict } from "./sweepModel";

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
    runs: values.map((value, i) => ({ value, path: `/runs/${value}`, job: null, status: statuses[i]!, parent: value === 1.5, setting_value: value })),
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
  });
  it("offers the number settings of an analysis of conditions, a folder analysis's too, never the job's workers", () => {
    const domains = catalog.find((a) => a.id === "domains") as unknown as Analysis;
    const names = sweepable({ ...domains, params: [...domains.params, { name: "workers", kind: "integer" } as Param, { name: "enrich", kind: "number" } as Param] }).map((p) => p.name);
    expect(names).toContain("enrich");
    expect(names).not.toContain("workers");
    expect(sweepable({ ...domains, input: "folder", params: [{ name: "threshold_scale", kind: "number" } as Param] }).map((p) => p.name)).toEqual(["threshold_scale"]);
    expect(sweepable(undefined)).toEqual([]);
    // the voxel limit a limit in µm³ replaced is not offered: a repeat at other values of it would change nothing (r41)
    const sizes = { ...domains, input: "folder", params: [{ name: "min_size", kind: "integer" } as Param, { name: "min_size_um3", kind: "number" } as Param] } as Analysis;
    expect(sweepable(sizes, { min_size: 64, min_size_um3: 50 }).map((p) => p.name)).toEqual(["min_size_um3"]);
    // a limit left at 0 in µm³ is no second entry: one row, in the unit the run used
    expect(sweepable(sizes, { min_size: 64, min_size_um3: 0 }).map((p) => p.name)).toEqual(["min_size"]);
    // without the run's settings both units are offered
    expect(sweepable(sizes).map((p) => p.name)).toEqual(["min_size", "min_size_um3"]);
    const radius = { ...domains, input: "folder", params: [{ name: "bg_radius", kind: "integer" } as Param, { name: "bg_radius_um", kind: "number" } as Param] } as Analysis;
    expect(sweepable(radius, { bg_radius: 0, bg_radius_um: 3 }).map((p) => p.name)).toEqual(["bg_radius_um"]);
    expect(sweepable(radius, { bg_radius: 6, bg_radius_um: 0 }).map((p) => p.name)).toEqual(["bg_radius"]);
    expect(sweepable(radius, { bg_radius: 0, bg_radius_um: 0 }).map((p) => p.name)).toEqual(["bg_radius_um"]);
    // seed options the run's Split from did not read are not offered: Blob size and Peak height with Shape (r42)
    const seeds = { ...sizes, params: ["split_min_distance_um", "seed_sigma_um", "seed_h"].map((name) => ({ name, kind: "number" }) as Param) } as Analysis;
    expect(sweepable(seeds, { split_seeds: "distance", split_min_distance_um: 1 }).map((p) => p.name)).toEqual(["split_min_distance_um"]);
    expect(sweepable(seeds, { split_seeds: "log" }).map((p) => p.name)).toEqual(["seed_sigma_um"]);
    // nor the core size and the margin of objects the run drew by shape
    const flood = { ...sizes, params: ["split_core_fraction", "extent_local_otsu_um"].map((name) => ({ name, kind: "number" }) as Param) } as Analysis;
    expect(sweepable(flood, { split_flood: "distance" }).map((p) => p.name)).toEqual([]);
    expect(sweepable(flood, { split_flood: "intensity" }).map((p) => p.name)).toEqual(["split_core_fraction", "extent_local_otsu_um"]);
  });
  it("finds a setting's value in the run's manifest, else its default", () => {
    const enrich = { name: "enrich", group: "params", default: 1.5 } as Param;
    expect(settingValue({ params: { enrich: 2 } }, enrich)).toBe(2);
    expect(settingValue({}, enrich)).toBe(1.5);
    expect(settingValue(null, { name: "n_surface", group: null, default: "x" } as Param)).toBeNull();
    expect(settingValue({ n_surface: 3 }, { name: "n_surface", group: null, default: 5 } as Param)).toBe(3);
  });
  it("reads a folder analysis's settings from its record, never from the conditions an experiment resolved", () => {
    const threshold = { name: "threshold", kind: "choice", group: null, default: "li" } as Param;
    const [folder, manifest] = [{ input: "folder" as const }, { input: "manifest" as const }];
    const experiment = { config: { threshold: "otsu", resolved: { groups: [{ name: "A" }] } } };
    expect(settingValue(runSettings(experiment, folder), threshold)).toBe("otsu");
    expect(settingValue(runSettings({ config: { threshold: "yen" } }, folder), threshold)).toBe("yen");
    const enrich = { name: "enrich", group: "params", default: 1.5 } as Param;
    // whether its record keeps them in a resolved manifest is the catalog's word (its input), never a list of ids
    expect(settingValue(runSettings({ config: { resolved: { params: { enrich: 2 } } } }, manifest), enrich)).toBe(2);
    expect(settingValue(runSettings({ config: { params: { enrich: 3 } } }, manifest), enrich)).toBe(3);
    expect(runSettings({ config: null }, undefined)).toEqual({});
  });
  it("names a setting inside a sentence, keeping an acronym or symbol's case", () => {
    expect(inSentence("Brighter than surroundings by")).toBe("brighter than surroundings by");
    expect(inSentence("Accept a fit from R²")).toBe("accept a fit from R²");
    expect(inSentence("DAPI threshold")).toBe("DAPI threshold");
    expect(inSentence("σ of the blur")).toBe("σ of the blur");
  });
  it("writes a p or q to the digit that decides it against 0.05", () => {
    expect(pText(0.0502)).toBe("p = 0.0502");
    expect(pText(0.0498)).toBe("p = 0.0498");
    expect(pText(0.05)).toBe("p = 0.05");
    expect(pText(0.2)).toBe("p = 0.2");
    expect(pText(0.005)).toBe("p = 0.005");
    expect(pText(0.0004)).toBe("p = 0.0004");
    expect(pText(null)).toBe("no p");
  });
});

describe("whether a conclusion holds across the sweep", () => {
  it("holds when the same condition is highest and the trend stays clear and of the same sign", () => {
    const s = sweep({ 1.3: [1, 2, 3, 4], 1.5: [1, 2, 3, 5], 2: [0, 1, 2, 3] }, { 1.3: [0.8, 0.001], 1.5: [0.85, 0.0004], 2: [0.7, 0.01] });
    const v = verdict(readings(s, "volume_fraction"), 1.5, true);
    const claim = "High 1.5% highest; trend along the conditions' order ρ > 0";
    expect(v).toMatchObject({ claim, holds: true, broken: false, sentence: `The conclusion (${claim}) holds at all 3 values (1.3, 1.5 and 2). ${TREND_NOTE}` });
    // the verdict once in a short line, the rest apart from it (r1b M6)
    expect(v.lead).toBe(`The conclusion (${claim}) holds at all 3 values (1.3, 1.5 and 2).`);
    expect(v.because).toEqual([]);
    expect(v.notes).toEqual([TREND_NOTE]);
    // conditions that are not a series claim no trend
    expect(verdict(readings(s, "volume_fraction"), 1.5, false).claim).toBe("High 1.5% highest");
  });
  it("takes the run's test across all conditions as the conclusion when no pair is clear", () => {
    // Regression (corr M2): no pair clear yet Kruskal–Wallis q < 0.05 read as "no conclusion to test"
    const unclear = { 1.3: 0.2, 1.5: 0.2, 2: 0.2 };
    const s = sweep({ 1.3: [1, 2, 3, 4], 1.5: [1, 2, 3, 5], 2: [0, 1, 2, 3] }, { 1.3: [0.1, 0.6], 1.5: [0.1, 0.6], 2: [0.1, 0.6] }, undefined, unclear);
    const kw = (q: Record<number, number>) => ({ ...s, omnibus: Object.entries(q).map(([value, qv]) => ({ value: Number(value), measure: "volume_fraction", h: 9, p: qv, q: qv })) });
    const held = verdict(readings(kw({ 1.3: 0.01, 1.5: 0.002, 2: 0.03 }), "volume_fraction"), 1.5, true);
    expect(held.claim).toBe("the conditions differ overall");
    expect(held.sentence).toBe("The conclusion (the conditions differ overall) holds at all 3 values (1.3, 1.5 and 2). Kruskal–Wallis q < 0.05 at 3 of 3.");
    const lost = verdict(readings(kw({ 1.3: 0.01, 1.5: 0.002, 2: 0.3 }), "volume_fraction"), 1.5, true);
    expect(lost.sentence).toMatch(/holds at 1\.3 and 1\.5 but not at 2: the conditions do not differ clearly overall at 2 \(Kruskal–Wallis q = 0\.3\)/);
    // no test across all conditions (two conditions, or none written): no conclusion, as before
    expect(verdict(readings(s, "volume_fraction"), 1.5, true).claim).toBeNull();
  });
  it("says a run that tested nothing has no conclusion, never that no pair differs clearly (r13 walk-1 L-10)", () => {
    const s = sweep({ 1.3: [1, 2, 3, 4], 1.5: [1, 2, 3, 5], 2: [0, 1, 2, 3] }, { 1.3: [0.1, 0.6], 1.5: [0.1, 0.6], 2: [0.1, 0.6] });
    const untested = { ...s, contrasts: s.contrasts.map((c) => ({ ...c, p: null, q: null })), trends: s.trends.map((t) => ({ ...t, p: null, q: null })) };
    const v = verdict(readings(untested, "volume_fraction"), 1.5, true);
    expect(v.sentence).toMatch(/^This run tested no pairs, so there is no conclusion to test\./);
    expect(v.sentence).not.toMatch(/differs clearly|not tested\)/);
  });
  it("never reads a value with no test across all conditions as one where they do not differ", () => {
    // Regression (r11 R5b): a repeat that crashed wrote no Kruskal–Wallis test, and the verdict said the conditions
    // "do not differ clearly overall" there, with no p
    const unclear = { 1.3: 0.2, 1.5: 0.2, 2: 0.2 };
    const crashed = sweep({ 1.3: [1, 2, 3, 4], 1.5: [1, 2, 3, 5], 2: [0, 1, 2, 3] }, { 1.3: [0.1, 0.6], 1.5: [0.1, 0.6], 2: [0.1, 0.6] }, ["succeeded", "succeeded", "failed"], unclear);
    const kw = { ...crashed, omnibus: [1.3, 1.5].map((value) => ({ value, measure: "volume_fraction", h: 9, p: 0.01, q: 0.01 })) };
    const v = verdict(readings(kw, "volume_fraction"), 1.5, true);
    expect(v.sentence).not.toMatch(/do not differ|not clear/);
    expect(v).toMatchObject({
      claim: "the conditions differ overall",
      holds: false,
      broken: false,
      sentence: "The conclusion (the conditions differ overall) holds at 1.3 and 1.5. Not tested at 2: the run at 2 did not finish.",
    });
    // a run that finished yet wrote no such test says so, never that it failed
    const finished = { ...kw, runs: kw.runs.map((r) => ({ ...r, status: "succeeded" })) };
    expect(verdict(readings(finished, "volume_fraction"), 1.5, true).sentence).toBe(
      "The conclusion (the conditions differ overall) holds at 1.3 and 1.5. Not tested at 2: the run at 2 wrote no test across all conditions.",
    );
    // with no other value tested, the conclusion is not yet tested elsewhere
    const alone = { ...kw, omnibus: kw.omnibus.filter((o) => o.value === 1.5) };
    expect(verdict(readings(alone, "volume_fraction"), 1.5, true).sentence).toBe(
      "The conclusion (the conditions differ overall) is not tested at another value: the run at 1.3 wrote no test across all conditions; the run at 2 did not finish.",
    );
    // and where another value breaks it, the untested one is still said apart
    const broken = { ...kw, omnibus: [...kw.omnibus.filter((o) => o.value === 1.5), { value: 1.3, measure: "volume_fraction", h: 1, p: 0.4, q: 0.4 }] };
    expect(verdict(readings(broken, "volume_fraction"), 1.5, true).sentence).toBe(
      "The conclusion (the conditions differ overall) holds at 1.5 but not at 1.3: the conditions do not differ clearly overall at 1.3 (Kruskal–Wallis q = 0.4). Not tested at 2: the run at 2 did not finish.",
    );
    // said in parts: the verdict line, the reason each value fails, what else
    const parts = verdict(readings(broken, "volume_fraction"), 1.5, true);
    expect(parts.lead).toBe("The conclusion (the conditions differ overall) holds at 1.5 but not at 1.3.");
    expect(parts.because).toEqual(["the conditions do not differ clearly overall at 1.3 (Kruskal–Wallis q = 0.4)"]);
    expect(parts.notes).toEqual(["Not tested at 2: the run at 2 did not finish."]);
  });
  it("says higher, not highest, of two conditions, and how many values have finished", () => {
    const s = sweep({ 1.3: [1, 2, 3, 4], 1.5: [1, 2, 3, 5], 2: [0, 1, 2, 3] }, { 1.3: [0.1, 0.6], 1.5: [0.1, 0.6], 2: [0.1, 0.6] });
    expect(verdict(readings(s, "volume_fraction"), 1.5, false, { conditions: 2 }).claim).toBe("High 1.5% higher");
    expect(finishedText(2, ["3"])).toBe("the 2 values finished so far");
    expect(finishedText(3, [])).toBe("all 3 values");
    // Regression (supp 7): two values are "both"
    expect(finishedText(2, [])).toBe("both values");
  });
  it("names the value it breaks at, and how", () => {
    const highest = sweep({ 1.3: [1, 2, 5, 4], 1.5: [1, 2, 3, 5], 2: [0, 1, 2, 3] }, { 1.3: [0.8, 0.001], 1.5: [0.85, 0.0004], 2: [0.31, 0.21] });
    expect(verdict(readings(highest, "volume_fraction"), 1.5, true).sentence).toBe(
      `The conclusion (High 1.5% highest; trend along the conditions' order ρ > 0) holds at 1.5 but not at 1.3 and 2: Mid 1% is highest at 1.3; the trend is not clear at 2 (ρ +0.31, q = 0.21). ${TREND_NOTE}`,
    );
    const reversed = sweep({ 1.3: [1, 2, 3, 4], 1.5: [1, 2, 3, 5], 2: [5, 2, 1, 6] }, { 1.3: [0.8, 0.001], 1.5: [0.85, 0.0004], 2: [-0.6, 0.02] });
    expect(verdict(readings(reversed, "volume_fraction"), 1.5, true).sentence).toMatch(/the trend reverses at 2 \(ρ −0\.60\)\. The trend is/);
    const alone = sweep({ 1.3: [4, 2, 3, 1], 1.5: [1, 2, 3, 5], 2: [5, 1, 1, 1] }, { 1.3: [-0.1, 0.5], 1.5: [0.2, 0.4], 2: [Number.NaN, Number.NaN] });
    expect(verdict(readings(alone, "volume_fraction"), 1.5, true).sentence).toBe(
      "The conclusion (High 1.5% highest) holds at 1.5 but not at 1.3 and 2: Gel is highest at 1.3; Gel is highest at 2.",
    );
  });
  it("names a reversal only where it is clear: another condition higher by a mean alone is \"not clear\" (r29 R29-1)", () => {
    // Gel's mean is higher at 1.3 (q = 0.73) and at 2 (q = 0.01); only the clear one is said as a reversal
    const alone = sweep({ 1.3: [4, 2, 3, 1], 1.5: [1, 2, 3, 5], 2: [5, 1, 1, 1] }, { 1.3: [-0.1, 0.5], 1.5: [0.2, 0.4], 2: [Number.NaN, Number.NaN] }, undefined, { 1.3: 0.73 });
    expect(verdict(readings(alone, "volume_fraction"), 1.5, true).sentence).toBe(
      "The conclusion (High 1.5% highest) holds at 1.5 but not at 1.3 and 2: the difference is not clear at 1.3 (q = 0.73); Gel is highest at 2.",
    );
  });
  it("tests no conclusion when no one condition is highest at the run's own value", () => {
    const tie = sweep({ 1.3: [1, 1, 1, 1], 1.5: [2, 2, 1, 1], 2: [1, 2, 3, 4] }, { 1.3: [0, 1], 1.5: [0, 1], 2: [0, 1] });
    expect(verdict(readings(tie, "volume_fraction"), 1.5, true)).toMatchObject({ claim: null, holds: false });
    expect(verdict(readings(tie, "volume_fraction"), 9, true).claim).toBeNull();
    const lost = sweep({ 1.3: [1, 1, 1, 1], 1.5: [1, 2, 3, 5], 2: [1, 2, 3, 4] }, { 1.3: [0, 1], 1.5: [0.5, 0.2], 2: [0.5, 0.2] });
    expect(verdict(readings(lost, "volume_fraction"), 1.5, false).sentence).toMatch(/no one condition is highest at 1\.3/);
    // Regression (ood M9): a value past what the stacks hold measured nothing, read as "no one condition is highest"
    const gone = sweep({ 1.3: [Number.NaN, Number.NaN, Number.NaN, Number.NaN], 1.5: [1, 2, 3, 5], 2: [1, 2, 3, 4] }, { 1.3: [Number.NaN, Number.NaN], 1.5: [0.5, 0.2], 2: [0.5, 0.2] });
    expect(readings(gone, "volume_fraction")[0]).toMatchObject({ highest: null, unknown: "unmeasured" });
    expect(verdict(readings(gone, "volume_fraction"), 1.5, false).sentence).toMatch(/nothing was measured at 1\.3 \(its run says why\)/);
  });
  it("calls a highest mean a conclusion only when the run's own test is clear, as its board does", () => {
    const means = { 1.3: [1, 2, 3, 4], 1.5: [1, 2, 3, 5], 2: [1, 2, 5, 3] };
    const flat: Record<number, [number, number]> = { 1.3: [0.3, 0.2], 1.5: [0.3, 0.2], 2: [0.3, 0.2] };
    const unclear = sweep(means, flat, undefined, { 1.3: 0.2, 1.5: 0.2, 2: 0.2 });
    expect(verdict(readings(unclear, "volume_fraction"), 1.5, true)).toMatchObject({
      claim: null,
      holds: false,
      broken: false,
      sentence: "No pair of conditions differs clearly at this run's own value (the highest mean against the lowest, q = 0.2), so there is no conclusion to test. The highest mean is High 1.5% at 1.3 and 1.5; Mid 1% at 2.",
    });
    // Regression (corr L8): the run's own Kruskal–Wallis q, not clear either, is stated beside the pair's
    const kwNotClear = { ...unclear, omnibus: [{ value: 1.5, measure: "volume_fraction", h: 2, p: 0.33, q: 0.33 }] };
    expect(verdict(readings(kwNotClear, "volume_fraction"), 1.5, true).sentence).toMatch(/^No pair of conditions differs clearly at this run's own value \(the highest mean against the lowest, q = 0\.2; Kruskal–Wallis q = 0\.33\), so there/);
    const same = sweep({ 1.3: [1, 2, 3, 4], 1.5: [1, 2, 3, 5], 2: [1, 2, 3, 6] }, flat, undefined, { 1.3: 0.2, 1.5: 0.2, 2: 0.2 });
    expect(verdict(readings(same, "volume_fraction"), 1.5, false).sentence).toMatch(/The highest mean stays High 1\.5% at all 3 values\.$/);
    // clear at the run's own value, not at another: the conclusion breaks there
    const fades = sweep(means, flat, undefined, { 1.3: 0.2 });
    expect(verdict(readings({ ...fades, means: fades.means.map((m) => (m.value === 2 ? { ...m, mean: [1, 2, 3, 4][order.indexOf(m.condition)]! } : m)) }, "volume_fraction"), 1.5, false).sentence).toBe(
      "The conclusion (High 1.5% highest) holds at 1.5 and 2 but not at 1.3: the difference is not clear at 1.3 (q = 0.2).",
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
    expect(verdict(readings(s, "volume_fraction"), 0.95, false)).toMatchObject({
      claim: null,
      holds: false,
      broken: false,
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
    expect(progressText(sweep(means, rho, ["failed", "succeeded", "cancelled"]))).toBe("1 of 3 runs has finished; the runs at 1.3 and 2 did not finish, so those values are missing.");
  });
  it("says nothing holds before a second value has finished, nor everywhere while values still run", () => {
    const means = { 1.3: [1, 2, 3, 4], 1.5: [1, 2, 3, 5], 2: [0, 1, 2, 3] };
    const rho: Record<number, [number, number]> = { 1.3: [0.8, 0.001], 1.5: [0.8, 0.001], 2: [0.8, 0.001] };
    const running = sweep(means, rho, ["running", "succeeded", "queued"]);
    const own = { ...running, means: running.means.filter((m) => m.value === 1.5) };
    expect(waitingFor(own)).toEqual(["1.3", "2"]);
    expect(verdict(readings(own, "volume_fraction"), 1.5, false, { waiting: waitingFor(own) })).toMatchObject({
      claim: "High 1.5% highest",
      holds: false,
      broken: false,
      sentence: "The conclusion (High 1.5% highest) is not yet tested at another value: waiting for 1.3 and 2.",
    });
    // a finished sweep with no other value to test says so plainly: no "yet", no "no other value finished" (r44 E43-1)
    expect(verdict(readings(own, "volume_fraction"), 1.5, false).sentence).toBe("The conclusion (High 1.5% highest) is not tested at another value.");
    const two = { ...running, means: running.means.filter((m) => m.value !== 2) };
    expect(verdict(readings(two, "volume_fraction"), 1.5, false, { waiting: ["2"] })).toMatchObject({
      holds: false,
      broken: false,
      sentence: "The conclusion (High 1.5% highest) holds at the 2 values finished so far (1.3 and 1.5). Waiting for 2.",
    });
    const flat = sweep(means, rho, undefined, { 1.3: 0.2, 1.5: 0.2, 2: 0.2 });
    expect(verdict(readings(flat, "volume_fraction"), 1.5, false, { waiting: ["4"] }).sentence).toMatch(/The highest mean stays High 1\.5% at the 3 values finished so far\. Waiting for 4\.$/);
  });
  it("tests nothing when the runs counted time points as samples, and names the files", () => {
    const means = { 1.3: [1, 2, 3, 4], 1.5: [1, 2, 3, 5] };
    const s = { ...sweep(means, { 1.3: [0.8, 0.001], 1.5: [0.8, 0.001] }), untested: "its time points were counted as samples", files: { Gel: 2, "Low 0.5%": 2, "Mid 1%": 1, "High 1.5%": 3 } };
    const why = untestedText(s);
    expect(why).toBe("No test is possible: its time points were counted as samples (2, 2, 1 and 3 files).");
    expect(verdict(readings(s, "volume_fraction"), 1.5, true, { untested: why })).toMatchObject({ claim: null, holds: false, broken: false, sentence: why });
    expect(untestedText({ ...s, files: {} })).toBe("No test is possible: its time points were counted as samples.");
    expect(untestedText({ ...s, untested: null })).toBeNull();
  });
  it("finds the repeats that ended without results, to run again", () => {
    const means = { 1.3: [1, 2, 3, 4], 1.5: [1, 2, 3, 5], 2: [0, 1, 2, 3] };
    const rho: Record<number, [number, number]> = { 1.3: [0.8, 0.001], 1.5: [0.8, 0.001], 2: [0.8, 0.001] };
    const s = sweep(means, rho, ["cancelled", "succeeded", "failed"]);
    // the failed run at 2 still wrote its tables: only 1.3 is missing
    const gone = { ...s, means: s.means.filter((m) => m.value !== 1.3) };
    expect(missingRuns(gone).map((r) => r.setting_value)).toEqual([1.3]);
    expect(missingRuns(s)).toEqual([]);
  });
  it("names long and numeric conditions as the board does", () => {
    const long = "A condition with a very long name that goes on and on, day 14";
    const names = [long, "2", "Mid 1%", "High 1.5%"];
    const s = sweep({ 1.3: [5, 2, 3, 4], 1.5: [1, 9, 3, 5] }, { 1.3: [0.1, 0.5], 1.5: [0.1, 0.5] });
    const rename = (c: string) => names[order.indexOf(c)]!;
    const both = {
      ...s,
      conditions: names,
      means: s.means.map((m) => ({ ...m, condition: rename(m.condition) })),
      contrasts: s.contrasts.map((c) => ({ ...c, group_a: rename(c.group_a), group_b: rename(c.group_b) })),
    };
    const v = verdict(readings(both, "volume_fraction"), 1.5, false);
    expect(v.claim).toBe("condition 2 highest");
    expect(v.sentence).toMatch(/: A condition with a very….*day 14 is highest at 1\.3\.$/);
    expect(v.sentence).not.toContain("goes on and on");
    expect(v.broken).toBe(true);
  });
  it("reads no trend over right-censored values, as the trend run refuses one", () => {
    const means = { 1: [1, 2, 3, 4], 1.5: [1, 2, 3, 4] };
    const rho: Record<number, [number, number]> = { 1: [0.9, 0.0001], 1.5: [0.9, 0.0001] };
    const s = sweep(means, rho, undefined, { 1: 0.2, 1.5: 0.2 }, { 1: [0, 2, 0, 0] });
    expect(readings(s, "volume_fraction")[0]).toMatchObject({ rho: null, trendQ: null, censored: 2 });
    expect(verdict(readings(s, "volume_fraction"), 1.5, true).sentence).toMatch(/at 1 2 values lie beyond the depths sampled, so no trend is read there\./);
  });
  it("says where a trend leaves a condition out, rather than an uncomputed ρ", () => {
    const sw = sweep({ 1: [NaN, 2, 3, 4], 1.5: [1, 2, 3, 4] }, { 1: [0.87, 0.0001], 1.5: [0.9, 0.0001] }, undefined, { 1: 0.2, 1.5: 0.2 });
    const nan = { ...sw, means: sw.means.map((m) => (Number.isNaN(m.mean) ? { ...m, mean: null } : m)) };
    expect(verdict(readings(nan, "volume_fraction"), 1.5, true).sentence).toMatch(/at 1 Gel has no value, so no trend runs over every condition\./);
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
    // never while a score is still to come: the value not yet scored may score higher
    const pending = { ...named, runs: named.runs.map((r, i) => ({ ...r, score: i === 2 ? "queued" : "succeeded" })) };
    expect(bestScore({ ...pending, scores: [score(0, 0.9), score(1, 0.7)] }, "f1", 1)).toBeNull();
    expect(bestScore({ ...named, scores: [score(0, 0.9, 0.85, 0.95), score(1, 0.7, 0.6, 0.8)] }, "f1", 1)).toBe(
      "Highest at Otsu: 0.900 (95% CI 0.850 to 0.950); the run's own Li: 0.700 (95% CI 0.600 to 0.800). Their 95% intervals do not overlap.",
    );
    expect(bestScore({ ...named, scores: [score(0, 0.9), score(1, 0.85)] }, "f1", 1)).toBe("Highest at Otsu: 0.900; the run's own Li: 0.850. Their 95% intervals overlap: these images do not tell the two apart.");
    expect(bestScore({ ...named, scores: [score(0, 0.9), score(1, 0.9)] }, "f1", 1)).toBe("Highest at Otsu and Li: 0.900.");
    expect(bestScore({ ...named, scores: [score(1, 0.9), score(2, 0.5)] }, "f1", 1)).toBe("Highest at Li: 0.900, the run's own value.");
    expect(bestScore({ ...named, scores: [score(0, 0.9), score(2, null)] }, "f1", 1)).toBe("Highest at Otsu: 0.900.");
  });
  it("says while scores are still being computed, and which did not finish", () => {
    const runs = (scores: (string | null)[]) => ({ ...named, runs: named.runs.map((r, i) => ({ ...r, score: scores[i] })) });
    expect(scoringText(runs([null, null, null]))).toBeNull();
    expect(scoringText(runs(["succeeded", "succeeded", "succeeded"]))).toBeNull();
    expect(scoringText(runs(["succeeded", "queued", "failed"]))).toBe("1 of 3 scores is still being computed; the score at Triangle did not finish.");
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

describe("when a sweep is read again", () => {
  it("changes only when one of its runs or their scores changes state, never on a poll or another job", () => {
    // Regression (corr M2): the whole sweep was read every 3 s while a run went on
    const job = (id: string, status: string, extra: Partial<Job>) => ({ id, kind: "domains", label: "", created: 1, status, ...extra }) as Job;
    const parent = job("p", "succeeded", { output_dir: "/runs/a" });
    const rep = job("r", "running", { output_dir: "/runs/b", sweep: { setting: "enrich", value: 2, parent: "/runs/a" } });
    const score = job("s", "queued", { kind: "validate", source: "/runs/b" });
    const other = job("o", "running", { output_dir: "/elsewhere" });
    const before = sweepJobs([parent, rep, score, other], "/runs/a");
    expect(sweepJobs([parent, rep, score, { ...other, status: "succeeded" }], "/runs/a")).toBe(before);
    expect(sweepJobs([parent, { ...rep, status: "succeeded" }, score, other], "/runs/a")).not.toBe(before);
    expect(sweepJobs([parent, rep, { ...score, status: "running" }, other], "/runs/a")).not.toBe(before);
    // read from a repeat, the same jobs
    expect(sweepJobs([parent, rep, score, other], "/runs/b")).toBe(before);
  });
});

describe("the measures a sweep shows as tested separately (r15 Live/Dead R15-1)", () => {
  it("says a single test is corrected for nothing, and several are corrected among themselves", () => {
    const base = sweep({ 1: [1, 2, 3], 1.5: [1, 2, 3] }, { 1: [0.9, 0.01], 1.5: [0.9, 0.01] });
    const one = { ...base, separate: ["dead"], contrasts: [...base.contrasts, { value: 1.5, measure: "dead", group_a: "A", group_b: "B", cliffs_delta: 1, p: 0.03, q: 0.03 }] };
    expect(separateNote(one)).toBe("Tested apart from the main measures: one test in each run, so no correction for multiple testing.");
    const three = { ...base, separate: ["volume_fraction"] };
    expect(separateNote(three)).toBe("Corrected for multiple testing among themselves (6 tests in each run), apart from the main measures, as the run tested them.");
  });
});

// r41 NL-F: a repeat that counted no objects made the sweep unreadable; r42: the measure is compared among the values that
// made it, and the ones that did not are said
describe("measures some values did not make", () => {
  const runs = (values: number[]) => values.map((value) => ({ value, path: `/r/${value}`, status: "succeeded" })) as Sweep["runs"];
  it("are said plainly, by the values that lack them", () => {
    const sw = { names: ["Dense nuclei (spheroids)", "None", "Other"], runs: runs([0, 1, 2]), unshared: { n_objects: [1] } };
    expect(unsharedNotes(sw, () => "Number of objects")).toEqual(["Not measured at None, so compared among the other values only: number of objects."]);
    expect(unsharedNotes({ names: [], runs: [] }, () => "")).toEqual([]);
  });
  // r43 SW-1: of two values, one made the measure: nothing to compare, and nothing still to wait for
  it("say a measure only one value made is measured there alone, never waiting for a second value", () => {
    const sw = { names: ["Dense nuclei (spheroids)", "None"], runs: runs([0, 1]), unshared: { n_objects: [1] } };
    expect(unsharedNotes(sw, () => "Objects counted")).toEqual(["Objects counted was measured only at Dense nuclei (spheroids), so there is nothing to compare."]);
    // split touching objects 1 → 0: the value 0 counts none
    const split = { names: [], runs: runs([0, 1]), unshared: { n_objects: [0], median_eq_diameter_um: [0], density_per_mm3: [0] } };
    expect(unsharedNotes(split, (m) => m)).toEqual(["N_objects, median_eq_diameter_um and density_per_mm3 were measured only at 1, so there is nothing to compare."]);
    const one = [{ value: 0, name: "Dense nuclei (spheroids)", highest: "Dense", q: null, rho: null, p: null, trendQ: null, overallQ: null, unknown: null, censored: 0, missing: [], failed: false }];
    const done = verdict(one, 0, false, { waiting: [], conditions: 2 }).sentence;
    expect(done).toContain("The higher mean is Dense at Dense nuclei (spheroids), the only value that measured it.");
    expect(done).not.toContain("finished so far");
    expect(verdict(one, 0, false, { waiting: ["None"], conditions: 2 }).sentence).toContain("at the one value finished so far");
  });
  it("are one sentence for all the measures the same values lack, a list not a line each", () => {
    const label = (m: string) => ({ n_objects: "Objects counted", diameter: "Typical object diameter", density: "Objects per mm³" })[m]!;
    const lacking = { n_objects: [1], diameter: [1], density: [1] };
    const three = { names: ["Dense nuclei (spheroids)", "None", "Other"], runs: runs([0, 1, 2]), unshared: lacking };
    expect(unsharedNotes(three, label)).toEqual(["Not measured at None, so compared among the other values only: objects counted, typical object diameter and objects per mm³."]);
    const two = { names: ["Dense nuclei (spheroids)", "None"], runs: runs([0, 1]), unshared: lacking };
    expect(unsharedNotes(two, label)).toEqual(["Objects counted, typical object diameter and objects per mm³ were measured only at Dense nuclei (spheroids), so there is nothing to compare."]);
  });
  it("say a measure no value made is left out of the comparison, and one sentence per set of lacking values", () => {
    const sw = { names: ["Otsu", "Li", "None"], runs: runs([0, 1, 2]), unshared: { n_objects: [2], diameter: [1, 2], gone: [0, 1, 2] } };
    expect(unsharedNotes(sw, (m) => ({ n_objects: "Objects counted", diameter: "Typical object diameter", gone: "Junctions" })[m]!)).toEqual([
      "Not measured at None, so compared among the other values only: objects counted.",
      "Typical object diameter was measured only at Otsu, so there is nothing to compare.",
      "Not measured at Otsu, Li and None, so left out of the comparison: junctions.",
    ]);
  });
  it("count the values of a number sweep from its runs", () => {
    expect(unsharedNotes({ names: [], runs: runs([1, 2, 3]), unshared: { m: [3] } }, () => "Measure")).toEqual(["Not measured at 3, so compared among the other values only: measure."]);
  });
  it("leave no conclusion to test when the run itself did not make the measure", () => {
    const v = verdict([], 0, false, { unmeasured: true });
    expect(v.claim).toBeNull();
    expect(v.sentence).toBe("This run did not measure it at its own value, so there is no conclusion to test; the other values are shown.");
  });
});

// review r1b M4: the sweep drew ± SEM at n = 3 where the run's own figures draw ± SD
describe("a sweep's error bars", () => {
  const mean = (n: number, sem: number | null = 0.1) => ({ measure: "m", value: 0, condition: "A", mean: 1, sem, n });
  it("are ± SD when every mean has fewer samples than the figures' rule, ± SEM otherwise", () => {
    expect(sweepSpread({ means: [mean(3), mean(4)] } as unknown as Sweep, "m")).toBe("SD");
    expect(sweepSpread({ means: [mean(3), mean(12)] } as unknown as Sweep, "m")).toBe("SEM");
    expect(sweepSpread({ means: [] } as unknown as Sweep, "m")).toBe("SEM");
    expect(spreadOf(mean(4, 0.5), "SD")).toBeCloseTo(1);
    expect(spreadOf(mean(4, 0.5), "SEM")).toBe(0.5);
    expect(spreadOf(mean(4, null), "SD")).toBeNull();
  });
});

// review r2 N8: one verdict sentence was said once for each of 13 measures
describe("a verdict the measures share", () => {
  const s = sweep({ 1.3: [1, 2, 3, 4], 1.5: [1, 2, 3, 5], 2: [0, 1, 2, 3] }, { 1.3: [0.1, 0.6], 1.5: [0.1, 0.6], 2: [0.1, 0.6] });
  const copy = <T extends { measure: string }>(rows: T[]) => [...rows, ...rows.map((r) => ({ ...r, measure: "n_domains" }))];
  const two = { ...s, measures: ["volume_fraction", "n_domains"], means: copy(s.means), contrasts: copy(s.contrasts), trends: copy(s.trends) };
  const said = (m: string) => verdict(readings(two, m), 1.5, true);
  it("is said once when every measure says it", () => {
    const all = [said("volume_fraction"), said("n_domains")];
    expect(all[0]!.sentence).toMatch(/holds at all 3 values/);
    expect(commonVerdict(all)).toBe(all[0]);
  });
  it("is not shared by fewer than two measures, nor when one differs or has none", () => {
    const same = said("volume_fraction");
    expect(commonVerdict([same])).toBeNull();
    expect(commonVerdict([])).toBeNull();
    expect(commonVerdict([same, null])).toBeNull();
    expect(commonVerdict([same, { ...same, sentence: "another" }])).toBeNull();
    expect(commonVerdict([same, { ...same, broken: true }])).toBeNull();
  });
});
