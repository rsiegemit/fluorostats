import { describe, expect, it } from "vitest";
import { methodsParagraph } from "./analyses";
import { omnibusOf } from "./methods";

const env = { python: "3.13.5", packages: { fluorostats: "0.9.1" } };

describe("a command's Methods in words", () => {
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
      "Across all conditions at once, each measure was also tested with a tie-corrected Kruskal–Wallis H test (permutation p: 100,000 random arrangements, seed 0), with Benjamini–Hochberg false-discovery-rate correction across the 2 measures.",
    );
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
