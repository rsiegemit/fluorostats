// Methods on a run's correction families and what it could not test or measure (round 12): the switched-on measures'
// own Kruskal–Wallis family, the full-depth comparisons refused because the stacks differ in depth, extra fields a run
// could not measure, and files a Live/Dead or bright-region run skipped.

import { describe, expect, it } from "vitest";
import { methodsParagraph } from "./analyses";
import type { Analysis } from "@/api/types";
import { omnibusOf, omnibusSentence, testedOf } from "./methods";

const KW = "Kruskal-Wallis H, tie-corrected (permutation p: 100,000 random arrangements, seed 0)";
const stacks = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `s${i + 1}`, path: `/d/s${i + 1}.tif` }));

describe("the omnibus sentence corrects each family apart", () => {
  // a depth run's omnibus.csv with retention switched on: two main windows, λ refused, two retention depths in their own family
  const rows = [
    { metric: "auc_normalized_0_40um", test: KW, p: 1e-5, family: "main" },
    { metric: "auc_normalized_full", test: KW, p: 1e-5, family: "main" },
    { metric: "lambda_um", test: "", p: null, reason: "censored", family: "main" },
    { metric: "retention_40um", test: KW, p: 1e-5, family: "secondary" },
    { metric: "retention_60um", test: KW, p: 1e-5, family: "secondary" },
  ];

  it("counts the main family only, and names the switched-on measures with their own correction", () => {
    const o = omnibusOf(rows)!;
    expect(o.n).toBe(2);
    expect(o.secondary).toEqual(["retention_40um", "retention_60um"]);
    const text = omnibusSentence(o);
    expect(text).toContain("two measures were also tested");
    expect(text).toContain("across the 2 measures.");
    expect(text).toContain("the measures switched on for this run, were tested across all conditions the same way, in a family of their own apart from the measures above (Benjamini–Hochberg correction across these 2 measures).");
  });

  it("says a single switched-on measure needed no correction, never 'corrected … not corrected'", () => {
    const text = omnibusSentence(omnibusOf([...rows.slice(0, 2), rows[3]!])!);
    expect(text).toContain("the measure switched on for this run, was tested across all conditions the same way, in a family of its own apart from the measures above (a single test, so no correction).");
    expect(text).not.toMatch(/corrected separately/);
  });

  it("calls an analysis's built-in secondary measure what it is, never 'switched on for this run' (r13 walk-1 M-a)", () => {
    const own = { id: "domains", secondary_metrics: ["median_eq_diameter_um"], secondary_built_in: true } as unknown as Analysis;
    const text = omnibusSentence(omnibusOf([...rows.slice(0, 2), { metric: "median_eq_diameter_um", test: KW, p: 0.01, family: "secondary" }])!, "domains", own);
    expect(text).toContain("Typical diameter, the analysis's secondary measure, was tested across all conditions the same way, in a family of its own");
    expect(text).not.toMatch(/switched on/);
  });

  it("names each switched-on measure in its analysis's words, as the pairs sentence does (r13 corr L11)", () => {
    const o = omnibusOf([...rows.slice(0, 2), { metric: "median_eq_diameter_um", test: KW, p: 0.01, family: "secondary" }])!;
    expect(omnibusSentence(o, "quant2d")).toContain("Typical object diameter (image median), the measure switched on for this run");
  });

  it("reads a table with no family column as one family", () => {
    expect(omnibusOf(rows.slice(0, 2).map(({ family: _family, ...r }) => r))).toEqual({ tests: [KW], n: 2, refused: [] });
  });
});

describe("the pairwise sentence lists the main measures once and names the switched-on family", () => {
  // the switched-on family is read from the table's family column, never from its correction's wording (r13 hc L-a)
  const row = (metric: string, correction: string) => ({ metric, test: "Mann-Whitney U, two-sided", correction, p: 0.01, family: correction === more ? "secondary" : "main" });
  const main = "Benjamini-Hochberg FDR across all tested rows";
  const more = "Benjamini-Hochberg FDR across the switched-on measures' tested rows";
  it("names every family by its measures, the switched-on one as such, never 'the 1 measure' (r13 corr R4)", () => {
    const tested = testedOf([row("volume_fraction", main), row("euler_number", main), row("n_objects", more), row("n_objects", more)]);
    const record = { tool: "quant3d", resolved: { groups: [{ name: "A", stacks: stacks(2) }, { name: "B", stacks: stacks(2) }] } };
    const text = methodsParagraph(record, undefined, tested);
    expect(text).toContain("across the 2 tests of volume fraction and Euler number and, separately, Benjamini–Hochberg false-discovery-rate correction across the 2 tests of the measure switched on for this run, objects counted)");
    expect(text).not.toMatch(/the 1 /);
  });

  it("tells two main families apart by name beside a switched-on one", () => {
    const auc = "Benjamini-Hochberg FDR across window × condition pair";
    const lambda = "Benjamini-Hochberg FDR across group pairs";
    const tested = testedOf([row("auc_normalized_0_40um", auc), row("auc_normalized_0_40um", auc), row("lambda_um", lambda), row("retention_40um", more), row("retention_40um", more)]);
    const record = { tool: "depth", resolved: { groups: [{ name: "A", stacks: stacks(2) }, { name: "B", stacks: stacks(2) }] } };
    const text = methodsParagraph(record, undefined, tested);
    expect(text).not.toMatch(/main measure|the 1 /);
    expect(text).toMatch(/across the 2 tests of normalised AUC[^;]*; penetration constant λ was a single test, not corrected/);
  });
});

describe("a trend side run says which measure it corrected apart (r13 walk-1 M-c)", () => {
  const record = { tool: "stats", table: "/d/per_stack.csv", analyses: ["trend"], order: ["A", "B", "C"], metrics: ["volume_fraction", "median_eq_diameter_um"] };
  it("names the secondary measure's own family", () => {
    expect(methodsParagraph({ ...record, secondary: ["median_eq_diameter_um"] })).toContain("Typical diameter was corrected in a family of its own, apart from the other measures, as in the run the table came from.");
  });
  it("says nothing of it for a run with one family", () => {
    expect(methodsParagraph(record)).not.toMatch(/family of its own/);
  });
});

describe("depth Methods states the same-depth rule and what it refused", () => {
  const record = {
    tool: "depth",
    resolved: { auc_windows_um: [[0, 100], "full"], n_surface: 3, groups: [{ name: "A", stacks: stacks(2) }, { name: "B", stacks: stacks(2) }] },
    stack_depth_um: { shallowest: 475.2, deepest: 499.2 },
  };
  const row = (window: string, p: number | null, reason = "") => ({ metric: "auc_normalized", window, test: "Mann-Whitney U, two-sided", correction: "Benjamini-Hochberg FDR across 3 tests", p, reason });

  it("names the rule and how many full-depth comparisons it left untested", () => {
    const tested = testedOf([row("0_100um", 0.01), row("full", null, "depths differ"), row("full", null, "depths differ")]);
    expect(tested?.depthsDiffer).toBe(2);
    const text = methodsParagraph(record, undefined, tested);
    expect(text).toContain("Full-depth areas were compared only between conditions whose stacks reach one depth (within one z-step, or 1 % of the deeper stack; the stacks reach 475.2–499.2 µm); 2 full-depth comparisons were not tested for that reason.");
    // said once: never again as "tested for 1 of the 3 comparisons; the other 2 were not tested (depths differ)" (r13 walk-1 L-8)
    expect(text).not.toMatch(/were not tested \(depths differ\)/);
    // an untested comparison for another reason is still said
    const few = testedOf([row("0_100um", null, "n<2"), row("full", null, "depths differ"), row("full", 0.2)]);
    expect(methodsParagraph(record, undefined, few)).toMatch(/not tested \(fewer than two samples with a value/);
  });

  it("defines the signal left at the depths the run asked for", () => {
    const text = methodsParagraph({ ...record, resolved: { ...record.resolved, retention_depths_um: [240] } });
    expect(text).toContain("The signal left at 240 µm was read from each normalised profile: the signal there as a share of the surface signal");
  });

  it("says nothing of the rule when the run refused no comparison for depth", () => {
    const text = methodsParagraph({ ...record, stack_depth_um: { shallowest: 475.2, deepest: 480 } }, undefined, testedOf([row("0_100um", 0.01), row("full", 0.02)]));
    expect(text).not.toMatch(/one depth|own depth/);
  });
});

describe("Live/Dead Methods on extra fields and skipped files", () => {
  const viability = (extra: Record<string, unknown>) => ({
    tool: "viability",
    resolved: { count_method: "cc", seg: { method: "otsu", opening: "ball" }, groups: [{ name: "A", stacks: [...stacks(2), { label: "x", path: "/d/x.oib", role: "aux" }] }] },
    ...extra,
  });

  it("says an extra field it could not measure was not measured, and why, never 'analysed'", () => {
    const text = methodsParagraph(viability({ extra_fields_not_measured: [{ file: "x.oib", condition: "A", error: "no live or dead dye in its channel names" }] }));
    expect(text).toContain("One additional field (x.oib) was recorded but could not be measured (no live or dead dye in its channel names).");
    expect(text).not.toContain("analysed but excluded");
  });

  it("says a channel refusal in plain words, never the engine's message with its setting (r13 corr L4)", () => {
    const error = "no channel name identifies the dead channel among ['Ch A', 'Ch B'], and the channel left by position (Ch A) is not a dead dye; set dead_channel to choose it";
    const text = methodsParagraph(viability({ extra_fields_not_measured: [{ file: "x.oib", condition: "A", error }] }));
    expect(text).toContain("was recorded but could not be measured (no channel name identifies its dead dye).");
    expect(text).not.toContain("dead_channel");
  });

  it("names the files the run could not measure", () => {
    const text = methodsParagraph(viability({}), undefined, null, [{ condition: "A", file: "s2.tif" }]);
    expect(text).toContain("One further file (s2.tif) could not be measured and was left out of the results.");
  });

  it("names how the 3D masks were opened from the recorded value, never the menu label", () => {
    const text = methodsParagraph(viability({}));
    expect(text).toContain("(a disk of radius 1 pixel on the projections; the 3D masks, used only for the live volume fraction and how much the projections overstate it, with a ball of radius 1 voxel)");
    expect(text).not.toMatch(/compared with: 3D/);
  });
});
