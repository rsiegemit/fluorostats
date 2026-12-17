import { describe, expect, it } from "vitest";
import { methodsParagraph } from "./analyses";
import { omnibusOf, rejectedFits, testedOf } from "./methods";

const env = { python: "3.13.5", packages: { fluorostats: "0.9.1" } };

describe("a figure's Methods in words (r33 real-data N3)", () => {
  const figure = { tool: "figure", kind: "strip", table: "/runs/r/final.csv", options: { group: "formulation", metric: ["nn_dist_um"], order: "Vehicle, Dose 0.5, Dose 1.0", center: "mean" }, _environment: env };

  it("says what a dot plot shows, never the internal kind name", () => {
    const text = methodsParagraph(figure);
    expect(text).not.toContain("(strip)");
    expect(text).toContain("a dot plot of ");
    expect(text).toContain("by the column “");
    expect(text).toContain("in the order Vehicle, Dose 0.5 and Dose 1.0");
    expect(text).toContain("each sample is a dot, and a bar across each group marks its mean");
  });

  it("says what a box plot shows, and counts a figure for each measure", () => {
    const text = methodsParagraph({ ...figure, kind: "box", options: { ...figure.options, metric: ["nn_dist_um", "nucleus_vol_cv"] } });
    expect(text).toContain("a box plot of ");
    expect(text).toContain("(one figure each)");
    expect(text).toContain("from the first to the third quartile with the median across");
  });

  it("states n per group from the figure's record, once when the measures agree (r37 real-data N1)", () => {
    const alike = { x: { Vehicle: 3, "Dose 0.5": 3, "Dose 1.0": 3 }, y: { Vehicle: 3, "Dose 0.5": 3, "Dose 1.0": 3 } };
    const text = methodsParagraph({ ...figure, options: { ...figure.options, metric: ["x", "y"] }, n_per_group: alike });
    expect(text).toContain("marks its mean. Each group has n = 3 samples.");
    expect(text.match(/ach group has n = 3 samples/g)).toHaveLength(1);
    expect(methodsParagraph({ ...figure, n_per_group: { nn_dist_um: { Vehicle: 3, "Dose 0.5": 5 } } })).toContain("marks its mean. Samples per group: Vehicle (n = 3) and Dose 0.5 (n = 5).");
  });

  it("states n for each measure when a group drew fewer values of one", () => {
    const options = { ...figure.options, metric: ["nn_dist_um", "nucleus_vol_cv"] };
    const text = methodsParagraph({ ...figure, options, n_per_group: { nn_dist_um: { A: 3, B: 3 }, nucleus_vol_cv: { A: 3, B: 2 } } });
    expect(text).toMatch(/For NN distance \(µm\), each group has n = 3 samples\./);
    expect(text).toMatch(/For nucleus volume CV, samples per group: A \(n = 3\) and B \(n = 2\)\./);
  });

  it("says no n for a figure whose record holds none (a run from before it was recorded)", () => {
    expect(methodsParagraph(figure)).not.toMatch(/\bn = /);
  });

  it("keeps another kind's name in brackets as before", () => {
    expect(methodsParagraph({ ...figure, kind: "forest", options: {} })).toContain("The figure (forest) was drawn with");
  });
});

describe("a command's Methods in words", () => {
  it("says the strict mean F1 of a scoring run that asked for it, and only then", () => {
    const validate = { tool: "validate", pred: "/runs/a/labels", truth: "/d/truth", iou: 0.5, _environment: env };
    const strict = /The strict mean F1 is the F1 at each intersection-over-union threshold from 0\.5 to 0\.9 in steps of 0\.05, averaged/;
    expect(methodsParagraph({ ...validate, strict_f1: true })).toMatch(strict);
    expect(methodsParagraph(validate)).not.toMatch(strict);
  });

  const stats = {
    tool: "stats",
    table: "/runs/r/per_stack.csv",
    group: "group",
    metrics: ["lambda_um", "auc_normalized_0_100um"],
    analyses: ["pairs"],
    groups: ["A", "B"],
    rows_used: 12,
    where: ["role=primary", "group!=Blank"],
    measure_where: ["lambda_um:lambda_fit_ok=1"],
    _environment: env,
  };

  it("writes every filter in words, never as the command line's COLUMN=VALUE", () => {
    const text = methodsParagraph(stats);
    expect(text).not.toMatch(/lambda_fit_ok|lambda_um:|role=|!=/);
    expect(text).toContain("penetration constant λ on its accepted values alone");
    expect(text).toContain("rows kept where “Sample or extra field” is “primary” and “Condition” is not “Blank”");
  });

  it("names the group column by its label", () => {
    const text = methodsParagraph(stats);
    expect(text).toContain("groups from the column “Condition”: A and B");
    expect(text).not.toContain("“group”");
  });

  it("quotes groups named by a number (r12 ood L12)", () => {
    expect(methodsParagraph({ ...stats, groups: ["1", "2"] })).toContain("groups from the column “Condition”: “1” and “2”");
  });

  it("counts many groups before their column, never in a parenthesis inside the sentence's own (r14 walk-4)", () => {
    const text = methodsParagraph({ ...stats, groups: Array.from({ length: 30 }, (_, i) => `G${i}`) });
    expect(text).toContain("30 groups from the column “Condition”");
    expect(text).not.toContain("))");
  });

  it("describes the Kruskal–Wallis test a Compare groups of three or more groups writes (round-10 tables-only HIGH)", () => {
    const kw = /Kruskal–Wallis test of each measure across all the groups/;
    expect(methodsParagraph({ ...stats, groups: ["A", "B", "C"] })).toMatch(kw);
    expect(methodsParagraph({ ...stats, analyses: ["pairs", "omnibus"], groups: ["A", "B", "C"] }).match(new RegExp(kw.source, "g"))).toHaveLength(1);
    expect(methodsParagraph(stats)).not.toMatch(kw);
  });

  it("names each measure a trend run did not test, and why, from its results (r10 leftovers)", () => {
    const trend = { ...stats, analyses: ["trend"], order: ["A", "B", "C"], groups: ["A", "B", "C"] };
    const refused = [{ metric: "lambda_um", reason: "the values of B and C lie beyond the depths sampled" }];
    expect(methodsParagraph(trend, undefined, null, [], { refused })).toContain("Penetration constant λ was not tested: the values of B and C lie beyond the depths sampled.");
    // one colon to a sentence (r13 corr L15)
    const gap = [{ metric: "lambda_um", reason: "values in 2 of the 4 ordered groups: not a trend" }];
    expect(methodsParagraph(trend, undefined, null, [], { refused: gap })).toContain("Penetration constant λ was not tested: values in 2 of the 4 ordered groups, not a trend.");
    const two = [...refused, { metric: "auc_normalized_0_100um", reason: "" }];
    expect(methodsParagraph(trend, undefined, null, [], { refused: two })).toContain(
      "Not tested: penetration constant λ (the values of B and C lie beyond the depths sampled) and normalised AUC, 0–100 µm.",
    );
    expect(methodsParagraph(trend)).not.toContain("not tested");
  });

  it("says a yes/no filter as yes or no, and a filter on another column of one measure as such", () => {
    const text = methodsParagraph({ ...stats, where: ["flagged=0"], measure_where: ["auc_normalized_0_100um:window_fully_imaged_0_100um=1"] });
    expect(text).toContain("is “no”");
    expect(text).toMatch(/normalised AUC.* only where .* is “yes”/i);
  });
});

describe("the omnibus test in Methods", () => {
  const quant = {
    tool: "quant3d",
    input_dir: "/d",
    threshold: "otsu",
    _environment: env,
  };
  const row = (metric: string, p: number | null, test: string) => ({ metric, p, test, correction: "Benjamini-Hochberg FDR across 2 measures" });

  it("describes the Kruskal–Wallis test across all conditions when the run recorded one", () => {
    const omnibus = omnibusOf([row("a", 0.01, "Kruskal-Wallis H, tie-corrected (permutation p: 100,000 random arrangements, seed 0)"), row("b", 0.2, "Kruskal-Wallis H, tie-corrected (permutation p: 100,000 random arrangements, seed 0)")]);
    const text = methodsParagraph(quant, undefined, null, [], { omnibus });
    expect(text).toContain(
      "Across all conditions at once, two measures were also tested with a tie-corrected Kruskal–Wallis H test (permutation p: 100,000 random arrangements, seed 0), with Benjamini–Hochberg false-discovery-rate correction across these measures.",
    );
  });

  it("names each measure the run did not test across all conditions, and why", () => {
    const kw = "Kruskal-Wallis H, tie-corrected (exact permutation p)";
    const omnibus = omnibusOf([row("a", 0.01, kw), row("b", 0.2, kw), { metric: "lambda_um", p: null, test: "", reason: "values in fewer than 3 conditions" }]);
    const text = methodsParagraph(quant, undefined, null, [], { omnibus });
    expect(text).toContain("Across all conditions at once, two measures were also tested");
    expect(text).toContain("Not tested across all conditions: penetration constant λ (values in fewer than 3 conditions).");
    const none = omnibusOf([{ metric: "lambda_um", p: null, test: "", reason: "values in fewer than 3 conditions" }]);
    expect(methodsParagraph(quant, undefined, null, [], { omnibus: none })).toContain("Not tested across all conditions: penetration constant λ (values in fewer than 3 conditions).");
    expect(methodsParagraph(quant, undefined, null, [], { omnibus: none })).not.toContain("also tested");
  });

  it("names each p method when they differ, and says a single test is not corrected", () => {
    const mixed = omnibusOf([row("a", 0.01, "Kruskal-Wallis H, tie-corrected (exact permutation p)"), row("b", 0.2, "Kruskal-Wallis H, tie-corrected (chi-squared approximation)")]);
    expect(methodsParagraph(quant, undefined, null, [], { omnibus: mixed })).toContain("tie-corrected Kruskal–Wallis H tests (exact permutation p or chi-squared approximation)");
    const one = omnibusOf([row("a", 0.01, "Kruskal-Wallis H, tie-corrected (exact permutation p)"), row("b", null, "")]);
    expect(methodsParagraph(quant, undefined, null, [], { omnibus: one })).toContain("(a single test, not corrected)");
  });

  it("says nothing for an older run with no omnibus table, or one that tested nothing", () => {
    expect(methodsParagraph(quant)).not.toMatch(/Kruskal/);
    expect(omnibusOf([])).toBeNull();
    expect(omnibusOf([row("a", null, "")])).toBeNull();
  });
});

describe("the correction in Methods", () => {
  const quant = { tool: "quant3d", input_dir: "/d", condition_from: "parent", _environment: env };
  const rows = (correction: string, n: number) => Array.from({ length: n }, (_, i) => ({ metric: `m${i % 2}`, test: "Mann-Whitney U, two-sided", correction, p: 0.01 }));

  it("names the correction the run recorded, never assuming Benjamini–Hochberg", () => {
    expect(methodsParagraph(quant, undefined, testedOf(rows("Benjamini-Hochberg FDR across 4 tests", 4)))).toContain("(Benjamini–Hochberg false-discovery-rate correction across the 4 tests)");
    const bonferroni = methodsParagraph(quant, undefined, testedOf(rows("Bonferroni across 4 tests", 4)));
    expect(bonferroni).toContain("(Bonferroni correction across the 4 tests)");
    expect(bonferroni).not.toContain("Benjamini");
    expect(methodsParagraph(quant, undefined, testedOf(rows("Holm across 4 tests", 4)))).toContain("(Holm correction across the 4 tests)");
    expect(methodsParagraph(quant, undefined, testedOf(rows("none (uncorrected)", 4)))).toContain("(not corrected for multiple tests)");
    // a wording this interface does not know is quoted as the run wrote it
    expect(methodsParagraph(quant, undefined, testedOf(rows("Storey q-values", 4)))).toContain("(Storey q-values; 4 tests)");
  });
});

describe("extra fields in Methods", () => {
  it("says a 2D or 3D run recorded its extra fields without measuring them", () => {
    const groups = [{ name: "Day 1", stacks: [{ path: "/d/a.tif" }, { path: "/d/b.tif", role: "aux" }, { path: "/d/c.tif", role: "aux" }] }];
    const text = methodsParagraph({ tool: "quant3d", input_dir: "/d", condition_from: "parent", resolved: { groups }, _environment: env });
    expect(text).toContain("Conditions: Day 1 (n = 1). Two additional fields were recorded with their condition but not measured.");
    expect(text).not.toContain("analysed but excluded");
  });
});

describe("the λ fits in Methods", () => {
  it("counts the stacks with no accepted fit, λ beyond the stack aside", () => {
    const columns = ["file", "lambda_fit_ok", "lambda_censored"];
    const rows = [["a", 1, ""], ["b", 0, ""], ["c", 0, "above"], ["d", "True", ""], ["e", false, ""]];
    expect(rejectedFits(columns, rows)).toEqual({ n: 2, of: 5 });
    expect(rejectedFits(["file"], rows)).toBeNull();
    const depth = { tool: "depth", resolved: { fit_r2_threshold: 0.85, groups: [{ name: "A", stacks: [{ path: "/d/a.tif" }] }] }, _environment: env };
    expect(methodsParagraph(depth, undefined, null, [], { rejected: { n: 3, of: 26 } })).toContain("fits with R² below 0.85 were rejected; 3 of 26 stacks had no accepted fit.");
    expect(methodsParagraph(depth, undefined, null, [], { rejected: { n: 0, of: 4 } })).toContain("were rejected; every stack's fit was accepted.");
    expect(methodsParagraph(depth, undefined, null, [], { censored: 13 })).toContain("λ was right-censored in 13 stacks.");
    expect(methodsParagraph(depth, undefined, null, [], { censored: 1 })).toContain("λ was right-censored in one stack.");
    // read with the fits, the censored stacks are counted once (r13 paper N5)
    const both = methodsParagraph(depth, undefined, null, [], { rejected: { n: 3, of: 26 }, censored: 13 });
    expect(both).toContain("3 of 26 stacks had no accepted fit, and 13 more had λ beyond the stack (right-censored).");
    expect(both).not.toContain("λ was right-censored in");
  });
});
