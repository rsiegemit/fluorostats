import { describe, expect, it } from "vitest";
// through the registry first, as the app loads them (methods and analyses import each other)
import { methodsParagraph } from "./analyses";
import { censoredSentence } from "./methodsDepth";
import { testedOf } from "./methods";

describe("Methods on λ beyond the depths sampled", () => {
  it("says a λ comparison with a censored condition is not tested, as the tests do", () => {
    const text = censoredSentence(3);
    expect(text).toContain("A λ comparison involving a condition with censored stacks was not tested, since their order is unknown");
    expect(text).toContain("λ was right-censored in three stacks.");
    expect(text).not.toContain("rest on the measured stacks alone");
  });
  it("says nothing of stacks it has not read, and says none when none were", () => {
    expect(censoredSentence(null)).toBe("");
    expect(censoredSentence(0)).toBe("No stack's λ lay beyond the depths sampled (none was right-censored).");
  });
  it("says the count once: not again when the fit sentence said it (r13 paper N5)", () => {
    expect(censoredSentence(13, false, true)).not.toContain("λ was right-censored in");
    expect(censoredSentence(13, false, true)).toMatch(/^A well-fitting λ longer than the stack/);
  });
});

const env = { version: "1.0", python: "3.13" };
const twoStacks = (name: string, background?: string) => ({ name, ...(background ? { background } : {}), stacks: [{ label: "1", path: `/d/${name}/1.oib` }, { label: "2", path: `/d/${name}/2.oib` }] });

describe("Methods on the λ pairs a depth run tested", () => {
  const run = { tool: "depth", status: "complete", _environment: env, resolved: { channel: 0, groups: ["A", "B", "C"].map((n) => twoStacks(n, "/d/blank.oib")) }, files_read: { stacks: [], backgrounds: ["/d/blank.oib"] } };
  const censored = "some samples' λ lie beyond what their stack can measure, so they are right-censored and their order is not known";
  const pair = (metric: string, p: number | null, reason = "", correction = "Benjamini-Hochberg FDR") => ({ metric, test: "Mann-Whitney U, two-sided", correction, p, reason });
  const auc = [0.01, 0.02, 0.03].map((p) => pair("auc_normalized_0_100", p));
  const lambda = (p: number | null) => pair("lambda_um", p, p === null ? censored : "", "Benjamini-Hochberg FDR (λ)");

  it("says how many of the λ pairs were tested and why the others were not", () => {
    const text = methodsParagraph(run, undefined, testedOf([...auc, lambda(0.04), lambda(null), lambda(null)]));
    expect(text).toContain(`Penetration constant λ was tested for 1 of the 3 pairs; the other 2 were not tested (${censored}).`);
  });

  it("says a measure none of whose pairs was tested was not tested, with why", () => {
    expect(methodsParagraph(run, undefined, testedOf([...auc, lambda(null), lambda(null), lambda(null)]))).toContain(`Penetration constant λ was not tested (${censored}).`);
  });

  it("points to the censoring rule it has just stated rather than repeating it, with no nested parentheses (r14 walk-2 L-d)", () => {
    const text = methodsParagraph(run, undefined, testedOf([...auc, lambda(0.04), lambda(null), lambda(null)]), [], { censored: 2 });
    expect(text).toContain("A λ comparison involving a condition with censored stacks was not tested");
    expect(text).toContain("Penetration constant λ was tested for 1 of the 3 pairs; the other 2 were not tested, as the censoring rule above says.");
    expect(text).not.toContain(censored);
    expect(text).not.toMatch(/\([^()]*\(/);
  });

  it("says nothing more when every pair was tested", () => {
    expect(methodsParagraph(run, undefined, testedOf([...auc, lambda(0.04), lambda(0.05), lambda(0.06)]))).not.toMatch(/was (not )?tested/);
  });
});

describe("the slices a depth run normalised to", () => {
  const run = { tool: "depth", status: "complete", _environment: env, resolved: { channel: 0, n_surface: 3, groups: ["A", "B"].map((n) => twoStacks(n)) }, files_read: { stacks: [], backgrounds: [] } };

  it("names the fewer slices a short stack's reference used, as depth.normalize_to_surface keeps one beyond it", () => {
    expect(methodsParagraph(run, undefined, null, [], { fewestSlices: 2 })).toContain(
      "Profiles were normalised to the mean of the first 3 slices at the surface (the first slice on the shortest stacks, of 2 slices, so that a depth beyond the reference remains)",
    );
    expect(methodsParagraph(run, undefined, null, [], { fewestSlices: 3 })).toContain("(the first 2 slices on the shortest stacks, of 3 slices,");
  });

  it("says no more when every stack is deeper than its reference, or its slices were not read", () => {
    expect(methodsParagraph(run, undefined, null, [], { fewestSlices: 4 })).toContain("the first 3 slices at the surface.");
    expect(methodsParagraph(run)).toContain("the first 3 slices at the surface.");
  });
});

describe("λ biased high without a blank", () => {
  const run = { tool: "depth", status: "complete", _environment: env, resolved: { channel: 0, groups: ["A", "B"].map((n) => twoStacks(n)) }, files_read: { stacks: [], backgrounds: [] } };
  const BIASED = "so λ is biased high";

  it("is said only when some stack has an accepted λ", () => {
    expect(methodsParagraph(run, undefined, null, [], { rejected: { n: 1, of: 4 }, censored: 1 })).toContain(BIASED);
    // every stack either not accepted or beyond the stack: no λ to be biased
    expect(methodsParagraph(run, undefined, null, [], { rejected: { n: 3, of: 4 }, censored: 1 })).not.toContain(BIASED);
    expect(methodsParagraph(run, undefined, null, [], { rejected: { n: 4, of: 4 }, censored: 0 })).not.toContain(BIASED);
  });
});

// gen-engine M1: a dye channel left to the run is named as the run chose it, never left unsaid
describe("the dye channel a depth or bright-region run chose by name", () => {
  const run = (tool: string) => ({ tool, status: "complete", _environment: env, resolved: { channel: null, groups: ["A", "B"].map((n) => twoStacks(n)) }, files_read: { stacks: [], backgrounds: [] } });
  it("names it as chosen automatically", () => {
    expect(methodsParagraph(run("depth"), undefined, null, [], { channelsUsed: ["FITC-dextran"] })).toContain("For each z-stack (FITC-dextran, chosen automatically),");
    expect(methodsParagraph(run("domains"), undefined, null, [], { channelsUsed: ["FITC"] })).toContain("Each z-stack (FITC, chosen automatically)");
  });
});
