import { describe, expect, it } from "vitest";
import type { Contrast, MetricSpec, StripGroup } from "../summaryModel";
import { captionLine, effectText, findingLead, findingSentence, gist, longNames, runCaveatParts, shortName } from "./findings";
import { filesPerCondition, findingPair, pseudoReplicated } from "./findings";

/** The run's caveat as its banner says it: the head, then why. */
const caveat = (...args: Parameters<typeof runCaveatParts>) => {
  const parts = runCaveatParts(...args);
  return parts && [parts.head, parts.why].filter(Boolean).join(" ");
};

describe("a count's tied conditions (r13 paper N13)", () => {
  it("say a whole mean of whole counts whole, never with decimals", () => {
    const count: MetricSpec = { column: "n_components", label: "Separate pieces", format: "number", help: "" };
    const one = (name: string, s: number) => group(name, s, [1, 1]);
    expect(findingLead(count, [group("A", 0, [3, 3]), one("B", 1), one("C", 2), one("D", 3)], [])).toMatch(/^Highest in A, lowest in 3 conditions \(1\)/);
    // samples that differ keep the mean's figures, as a measurement's
    expect(findingLead(count, [group("A", 0, [3, 4]), one("B", 1), group("C", 2, [0, 2])], [])).toMatch(/^Highest in A, lowest in 2 conditions \(1\.00\)/);
    // means that only read alike are no tie: the highest named, the other close (r15 quant walk S12)
    const cv: MetricSpec = { column: "cv", label: "CV", format: "number", help: "" };
    expect(findingLead(cv, [group("A", 0, [1.141, 1.141]), group("B", 1, [1.139, 1.139]), group("C", 2, [0.5, 0.5])], [])).toMatch(/^Highest in A \(1\.14\), with B close, lowest in C/);
    // one condition's whole count, whole
    expect(findingSentence(count, [group("A", 0, [31, 31])], [])).toMatch(/^Mean 31 in A,/);
    // one sample: its value, never the mean "from 1 sample" (design r3 R3-5)
    expect(findingSentence(count, [group("A", 0, [6639])], [])).toBe("6,639 in A (one sample).");
  });

  it("give the means of one sentence one precision (r15 ood L3)", () => {
    const area: MetricSpec = { column: "area", label: "Area", format: "number", help: "" };
    const at = (name: string, s: number, v: number) => group(name, s, [v - 0.001, v + 0.001]);
    const four = [at("A", 0, 4), at("B", 1, 4), at("C", 2, 0.5), at("D", 3, 0.5)];
    expect(findingLead(area, four, [])).toMatch(/^Highest in 2 conditions \(4\.00\), lowest in 2 conditions \(0\.50\)/);
    expect(findingSentence(area, [at("A", 0, 4), at("B", 1, 2), at("C", 2, 0.5)], [])).toMatch(/^Highest in A \(4\.00\), lowest in C \(0\.50\)\./);
  });

  it("says that a condition named highest or lowest rests on one sample (r17 synthetic S5)", () => {
    const area: MetricSpec = { column: "area", label: "Area", format: "number", help: "" };
    const groups = [group("Drug F", 0, [9]), group("Drug A", 1, [5, 6]), group("Ctrl", 2, [1, 2])];
    expect(findingLead(area, groups, [])).toMatch(/^Highest in Drug F \(1 sample\), lowest in Ctrl\b/);
    expect(findingSentence(area, groups, [])).toMatch(/^Highest in Drug F \([\d.]+, 1 sample\), lowest in Ctrl \([\d.]+\)\./);
    // the bracketed name takes its value after a colon
    const bracketed = [group("Drug (F)", 0, [9]), group("Ctrl", 1, [1, 2]), group("Drug A", 2, [5, 6])];
    expect(findingSentence(area, bracketed, [])).toMatch(/^Highest in Drug \(F\): [\d.]+, 1 sample, lowest in Ctrl/);
    // two or more samples say nothing more
    expect(findingLead(area, [group("A", 0, [9, 9]), group("B", 1, [5, 6]), group("C", 2, [1, 2])], [])).toMatch(/^Highest in A, lowest in C\b/);
  });
});

describe("a run that counted time points as samples (r8 correctness M1)", () => {
  it("reads none of its tests as clear, and says what a test of its files could reach", () => {
    const table = { columns: ["file", "condition"], rows: ["A", "B"].flatMap((c) => ["s1.tif", "s2.tif"].flatMap((f) => [1, 2, 3, 4, 5].map((t) => [`${f} [t ${t}]`, c]))) };
    const files = filesPerCondition(table, "condition", "file");
    expect([...files]).toEqual([["A", 2], ["B", 2]]);
    const clear: Contrast = { metric: "volume_fraction", window: "", a: "B", b: "A", nA: 10, nB: 10, p: 0.0004, q: 0.0019, delta: 1, test: "", correction: "", reason: "" };
    const [t] = pseudoReplicated([clear], files);
    expect(t!.q).toBeNull();
    expect(t!.reason).toBe("its time points were counted as samples, but they are repeated measures of one file: 2 and 2 independent files, whose own test cannot go below p = 0.33, so none can be clear");
    expect(captionLine([t!], [group("A", 0, [1, 2]), group("B", 1, [5, 6])])).toMatch(/^Not tested: its time points were counted as samples/);
    expect(filesPerCondition({ columns: ["stack", "group"], rows: [["s1_t1", "A"], ["s1_t2", "A"], ["s2_t1", "A"]] }, "group", "stack").get("A")).toBe(2);
  });
});
import { compareFacts, defaultPair, otherPairs, smallSampleNote, verdict } from "./compare";
import { planCorrections, planFacts, planFailure, planVerdict, simulationError } from "./plan";
import { deltaText, qText, statText, testsOf, valueText } from "./words";

const metric: MetricSpec = { column: "density_per_mm3", label: "Structures per mm³", format: "number", help: "" };
const share: MetricSpec = { column: "volume_fraction", label: "Share of gel volume", format: "percent", help: "" };

const group = (name: string, series: number, values: number[], aux: number[] = []): StripGroup => ({
  name,
  series,
  points: [...values.map((value, i) => ({ label: `${name} ${i + 1}`, value, aux: false })), ...aux.map((value) => ({ label: `${name} extra`, value, aux: true }))],
  mean: values.length ? values.reduce((a, v) => a + v, 0) / values.length : null,
  n: values.length,
  nPrimary: values.length,
  nAux: aux.length,
  missing: 0,
});

const test = (a: string, b: string, q: number | null, delta: number | null, p: number | null = q): Contrast => ({
  metric: "density_per_mm3",
  window: "",
  a,
  b,
  nA: 3,
  nB: 3,
  p,
  q,
  delta,
  test: "Mann-Whitney U, two-sided",
  correction: "BH",
  reason: q === null ? "n<2" : "",
});

const gel = group("Gel A", 6, [10, 18, 26]);
const low = group("Gel B 0.5%", 0, [100, 112, 124]);
const high = group("Gel B 1.5%", 2, [250, 309, 368], [900]);
const overlap = group("Gel B 1%", 1, [20, 200, 380]);

// Words that claim a difference; never allowed unless q < 0.05.
const CLAIM = /significan|differs|is higher than|clear difference|difference is clear|clearly/i;
// The house style: short sentences, numbers in parentheses, no semicolons.
const STYLE = /;/;
// A caption as read: the Unicode isolates that keep a right-to-left name in place are invisible.
const plain = (s: string) => s.replace(/[\u2068\u2069]/g, "");

describe("finding sentences", () => {
  it("says a clear result plainly, with the means in parentheses; its q is the caption's, said once", () => {
    const s = findingSentence(metric, [gel, high], [test("Gel B 1.5%", "Gel A", 0.012, 1)]);
    expect(s).toBe("Higher mean in Gel B 1.5% (309) than in Gel A (18.0). Every Gel B 1.5% sample is above every Gel A sample, a clear difference.");
    const mixed = findingSentence(metric, [gel, low, overlap], [test("Gel B 1%", "Gel A", 0.03, 0.6)]);
    expect(mixed).toBe("Highest in Gel B 1% (200), lowest in Gel A (18.0). The difference is clear.");
    expect(plain(captionLine([test("Gel B 1.5%", "Gel A", 0.012, 1)], [gel, high]))).toContain("q = 0.012");
  });

  it("writes a bracketed name's value after a colon, never two pairs of brackets", () => {
    // Regression (L4): "Highest in immuno 14D (100%) (33.0 %)"
    const bracketed = group("immuno 14D (100%)", 1, [300, 310, 320]);
    expect(findingSentence(metric, [gel, low, bracketed], [])).toMatch(/^Highest in immuno 14D \(100%\): 310, lowest in Gel A \(18\.0\)\./);
  });

  it("sets a right-to-left name apart, so its value in brackets stays after it", () => {
    // Regression (OOD naming/multilingual): "Highest in (9042) مجموعة المعالجة" — the bracket ran into the Arabic name
    const arabic = group("مجموعة المعالجة", 1, [9000, 9084]);
    expect(findingSentence(metric, [gel, arabic], [])).toBe("Higher mean in ⁨مجموعة المعالجة⁩ (9,040) than in Gel A (18.0).");
    expect(findingSentence(metric, [gel, low], [])).not.toMatch(/[⁨⁩]/); // a left-to-right name is left as it is
  });

  it("never claims a difference when q is not below 0.05, and says the difference isn't clear", () => {
    const tests = [test("Gel A", "Gel B 1.5%", 0.094, -1), test("Gel A", "Gel B 1%", 0.45, -0.4), test("Gel B 0.5%", "Gel B 1.5%", 0.05, -1)];
    for (const groups of [[gel, high], [gel, overlap], [low, high], [gel, low, high]]) {
      const s = findingSentence(metric, groups, tests);
      expect(s).not.toMatch(CLAIM);
      expect(s).not.toMatch(STYLE);
      expect(s).toMatch(/Their samples (don't )?overlap\.$|^Highest in [^.]*\)\.$/);
      expect(s).not.toMatch(/q =|samples each/); // the caveat is said once, for the run
    }
    expect(findingSentence(metric, [gel, low, high], tests)).toBe(
      "Highest in Gel B 1.5% (309), lowest in Gel A (18.0). Their samples don't overlap.",
    );
    expect(findingSentence(metric, [gel, overlap], tests)).toBe("Higher mean in Gel B 1% (200) than in Gel A (18.0). Their samples overlap.");
    // q = 0.05 exactly is not below 0.05
    const five = group("Gel B 1.5%", 2, [250, 300, 309, 330, 368]);
    expect(findingSentence(metric, [low, five], tests)).toMatch(/Their samples don't overlap\.$/);
  });

  it("never calls a tie a difference: equal means, as shown, are the same mean", () => {
    const a = group("Gel A", 0, [12.32, 12.32]);
    const b = group("Gel B", 1, [12.32, 12.32]);
    expect(findingSentence(metric, [a, b], [test("Gel A", "Gel B", 1, 0)])).toBe("The same mean in Gel A and Gel B (12.3). Their samples overlap.");
    const c = group("Gel C", 2, [12.318, 12.322]);
    expect(findingSentence(metric, [a, b, c], [])).toBe("The same mean in every condition (12.3).");
  });

  it("leaves why a measure was not tested to the caption, saying it once", () => {
    expect(findingSentence(metric, [gel, low, high], [])).toBe("Highest in Gel B 1.5% (309), lowest in Gel A (18.0).");
    const one = group("Gel A", 6, [18]);
    expect(findingSentence(metric, [one, high], [test("Gel A", "Gel B 1.5%", null, null)])).toBe("Higher mean in Gel B 1.5% (309) than in Gel A (18.0).");
    // one condition in all: the list's note says there is nothing to compare, so no card repeats it (r29 real-data N6)
    expect(findingSentence(metric, [gel], [])).toBe("Mean 18.0 in Gel A, from 3 samples.");    expect(findingSentence(metric, [group("Empty", 0, [])], [])).toBe("No sample has a value for this measure.");
  });

  it("leaves extra fields out of 'every sample'", () => {
    // the extra field (900) of Gel B 1.5% would not change the claim, but a low one would
    const withLowExtra = group("Gel B 1.5%", 2, [250, 309, 368], [5]);
    expect(findingSentence(metric, [gel, withLowExtra], [test("Gel B 1.5%", "Gel A", 0.01, 1)])).toMatch(/Every Gel B 1.5% sample is above/);
  });

  it("captions the strongest test as the run wrote it, on one results-sheet line, and gives a gist for the list", () => {
    const tests = [test("Gel A", "Gel B 1.5%", 0.094, -1), test("Gel A", "Gel B 1%", 0.45, -0.4)];
    expect(plain(captionLine(tests))).toBe("Gel A vs Gel B 1.5% · δ −1.00 · q = 0.094");
    expect(plain(captionLine([test("A", "B", 0.5, 0)]))).toBe("A vs B · δ 0.00 · q = 0.5");
    // a right-to-left name is set apart, so "vs" and the numbers keep their places beside it
    expect(captionLine([test("ג׳ל א", "B", 0.5, 0)])).toBe("\u2068ג׳ל א\u2069 vs B · δ 0.00 · q = 0.5");
    expect(captionLine([], [gel, high])).toBe("Not tested: this run saved no tests between conditions.");
    expect(captionLine([test("Gel A", "Gel B 1%", null, null)], [group("Gel A", 6, [18]), overlap])).toBe("Not tested: Gel A has one sample, and a test needs at least two in each condition.");
    expect(captionLine([test("Gel A", "Gel B 1%", null, null)])).toBe("Not tested: too few samples.");
    // a very long name is shortened in its middle in the sentences (the panel's tooltip has it whole), so it never runs on for lines
    const long = "A very long condition name that keeps going well past any reasonable chart label width – 10 % Gel A, 37 °C, day 14";
    const shown = shortName(long);
    expect(shown).toBe("A very long condition…°C, day 14");
    // cut at word breaks, never inside a word (aes A12)
    const fibro = shortName("Primary human dermal fibroblasts, passage 11, 10 ng per mL");
    expect(fibro.length).toBeLessThanOrEqual(40);
    const whole = new Set("Primary human dermal fibroblasts, passage 11, 10 ng per mL".split(/[\s,]+/));
    for (const side of fibro.split("…")) for (const w of side.split(/[\s,]+/).filter(Boolean)) expect(whole.has(w), w).toBe(true);
    expect(shortName("Gel A")).toBe("Gel A");
    const caption = captionLine([test(long, "Gel A", 0.01, 1)]);
    expect(plain(caption)).toBe(`${shown} vs Gel A · δ +1.00 · q = 0.01`);
    expect(longNames([group(long, 0, [1]), gel])).toBe(long);
    expect(longNames([gel])).toBeUndefined();
    // samples there, but none with a value (a fit that failed on each): said as it is
    const noValues = { ...group("Gel A", 6, []), nPrimary: 3, missing: 3 };
    expect(captionLine([test("Gel A", "Gel B 1%", null, null)], [noValues, overlap])).toBe("Not tested: no sample of Gel A has a value for this measure.");
    const oneValue = { ...group("Gel A", 6, [18]), nPrimary: 3, missing: 2 };
    expect(captionLine([test("Gel A", "Gel B 1%", null, null)], [oneValue, overlap])).toBe("Not tested: only 1 of the 3 samples of Gel A has a value for this measure.");
    expect(gist([gel, high], tests)).toBe("No clear difference");
    expect(gist([gel, high], [test("Gel A", "Gel B 1.5%", 0.01, -1)])).toBe("Higher in Gel B 1.5%");
    // values beyond the depths sampled cannot be ranked: the list says why there is no test (r10 desktop N17)
    const beyond = { ...group("72 h", 3, []), nPrimary: 3, censoredAbove: 3 };
    expect(gist([gel, beyond], [test("Gel A", "72 h", null, null)])).toBe("Not tested (censored)");
    // one pair tested beside the censored condition: its verdict, never "Not tested" beside its effect (r15 ood N13)
    expect(gist([gel, high, beyond], [test("Gel A", "Gel B 1.5%", 0.2, -0.78), test("Gel A", "72 h", null, null)])).toBe("No clear difference; 72 h censored");
    // a condition with no value at all (no accepted fit) is never passed over in silence
    const flat = { ...group("24 h", 3, []), nPrimary: 6 };
    expect(gist([gel, high, flat], [test("Gel A", "Gel B 1.5%", 0.01, -1)])).toBe("Highest measured in Gel B 1.5%, none in 24 h");
    expect(gist([gel, high], [])).toBe("Not tested");
  });

  it("says why nothing was tested when every sample has the same value, in words", () => {
    const tied = { ...test("A", "B", null, null), reason: "all values tied" };
    const zero = [group("A", 0, [0, 0]), group("B", 1, [0, 0])];
    expect(gist(zero, [tied])).toBe("None in any sample");
    expect(captionLine([tied], zero)).toBe("Not tested: every sample measured 0.");
    const same = [group("A", 0, [2, 2]), group("B", 1, [2, 2])];
    expect(gist(same, [tied])).toBe("Every sample the same");
    expect(captionLine([tied], same)).toBe("Not tested: every sample has the same value.");
  });

  it("captions the pair the finding names, highest against lowest, even when another pair ties on q", () => {
    // the sentence says "Highest in Gel B 1.5%, lowest in Gel A": the caption is that pair, its δ as the run's tables give it
    const ties = [test("Gel B 0.5%", "Gel B 1.5%", 0.094, -1), test("Gel A", "Gel B 1.5%", 0.094, -1)];
    expect(plain(captionLine(ties, [gel, low, high]))).toBe("Highest vs lowest: Gel A vs Gel B 1.5% · δ −1.00 · q = 0.094 · means ×0.0583");
    // with the run's U, and no fold change across a sign
    const withU = [{ ...test("Gel A", "Gel B 1.5%", 0.0012, -1), u: 0 }];
    expect(plain(captionLine(withU, [gel, high]))).toBe("Gel A vs Gel B 1.5% · δ −1.00 · U 0 · q = 0.0012 · means ×0.0583");
    expect(plain(captionLine(withU, [{ ...gel, mean: -1 }, high]))).toBe("Gel A vs Gel B 1.5% · δ −1.00 · U 0 · q = 0.0012");
    // the finding's pair was not tested: the strongest pair, named as such
    expect(plain(captionLine([test("Gel B 0.5%", "Gel B 1.5%", 0.2, -0.5)], [gel, low, high]))).toBe("Strongest pair: Gel B 0.5% vs Gel B 1.5% · δ −0.50 · q = 0.2");
  });

  it("says why a measure has no test in a few words", () => {
    const main = ["Share of gel volume", "Structures per mm³", "Brightness inside vs outside"];
    expect(captionLine([], [gel, high], main)).toBe("Not tested: not one of the main measures this run compares conditions on.");
    expect(captionLine([], [gel, high], ["Share of gel volume"])).toBe("Not tested: not the main measure this run compares conditions on.");
  });

  it("gives the results list the effect of the pair the panel is about, never another pair's (r8 injection N6)", () => {
    const tests = [test("Gel B 1.5%", "Gel A", 0.3, 0.6), test("Gel B 0.5%", "Gel A", 0.01, 1)];
    expect(effectText(tests, [gel, low, high])).toBe("large effect");
    expect(effectText(tests)).toBe("samples don't overlap");
    // the panel's pair (highest vs lowest) not tested: the pair the effect is of is named (r13 walk-6 L16)
    expect(effectText([test("Gel B 0.5%", "Gel A", 0.01, 1)], [gel, low, high])).toBe("Gel B 0.5% vs Gel A: samples don't overlap");
  });

  it("names the pair beside conditions whose values lie beyond the stack, which the row names first (r15 walk-6 L16)", () => {
    const beyond = { ...group("72 h", 3, []), nPrimary: 3, censoredAbove: 3 };
    // the one pair tested is the panel's own (the two with a value), yet the row's words are of 72 h
    expect(effectText([test("Gel B 0.5%", "Gel A", 0.01, 1)], [gel, low, beyond])).toBe("Gel B 0.5% vs Gel A: samples don't overlap");
  });

  it("gives an older run's p when it recorded no q, never 'could not be run' (r8 injection N10)", () => {
    const old = { ...test("Gel A", "Gel B 1.5%", 0.4, -1), q: null, p: 0.00004 };
    expect(captionLine([old], [gel, high])).toBe("Not tested: this older run recorded p = 4.0×10⁻⁵ but no q, so it is not read as clear or not.");
  });

  it("never says a measure is not a main one when the run tested its name in other units (r8: Mean cluster area)", () => {
    const units = new Map([["Mean cluster area", "px"]]);
    expect(captionLine([], [gel, high], ["Mean cluster area", "Coverage"], "Mean cluster area", units)).toBe("Not tested: the run tested Mean cluster area in px, not in these.");
  });
});

describe("the run's caveat", () => {
  it("says once, for the whole run, how far few samples let p fall when no difference is clear", () => {
    const t = (nA: number, nB: number, q: number) => ({ ...test("A", "B", q, 1), nA, nB });
    expect(caveat([t(3, 5, 0.094), t(3, 3, 0.2)])).toBe("No difference in this run is clear (every q ≥ 0.05). The tests compare 3–5 samples per condition, so the smallest p any can reach before correction is 0.0357.");
    expect(caveat([t(3, 5, 0.01)])).toBeNull(); // a clear result: each panel says so
    expect(caveat([t(6, 6, 0.3)])).toBe("No difference in this run is clear (every q ≥ 0.05).");
    expect(caveat([])).toBeNull();
    expect(caveat([test("A", "B", null, null)])).toBeNull();
    // the board says the headline and gives the reason on request
    expect(runCaveatParts([t(3, 5, 0.094)])).toEqual({ head: "No difference in this run is clear (every q ≥ 0.05).", why: "The tests compare 3–5 samples per condition, so the smallest p any can reach before correction is 0.0357." });
    expect(runCaveatParts([t(6, 6, 0.3)])).toEqual({ head: "No difference in this run is clear (every q ≥ 0.05).", why: "" });
    // a measure named as a place is never preceded by a second "in" (r14 corr R1); a q of exactly 0.05 is not clear (r14 corr H-A)
    const overall = [{ label: "in separate pieces", q: 0.01 }, { label: "Coverage", q: 0.02 }, { label: "Other", q: ((1 / 70) * 7) / 2 }];
    expect(runCaveatParts([t(6, 6, 0.3)], overall)!.head).toBe("The conditions differ overall in separate pieces and coverage (Kruskal–Wallis, largest q = 0.02), but no single pair can be resolved at this sample size (every pairwise q ≥ 0.05).");
  });
});

describe("Compare conditions", () => {
  const tests = [test("Gel B 1.5%", "Gel A", 0.094, 1, 0.036), test("Gel B 0.5%", "Gel A", 0.13, 1, 0.1), test("Gel B 1%", "Gel A", 0.67, 0.1, 0.6)];

  it("opens on the strongest pair with the control, the control second", () => {
    expect(defaultPair(tests, ["Gel A", "Gel B 1.5%"], "Gel A")).toEqual({ a: "Gel B 1.5%", b: "Gel A" });
    expect(defaultPair([test("Gel A", "Gel B 1%", 0.2, -0.5)], [], "Gel A")).toEqual({ a: "Gel B 1%", b: "Gel A" });
    expect(defaultPair([], ["X", "Y"], null)).toEqual({ a: "X", b: "Y" });
    expect(defaultPair([], ["X"], null)).toBeNull();
    // Plan opens on the pair the finding names: the highest mean against the lowest (A5)
    expect(findingPair([gel, low, high])).toEqual({ a: "Gel B 1.5%", b: "Gel A" });
    expect(findingPair([gel])).toBeNull();
  });

  it("gives an honest verdict either way", () => {
    expect(verdict(metric, high, gel, tests)).toBe("Every Gel B 1.5% sample is above every Gel A sample, but with 3 samples each the difference isn't clear.");
    expect(verdict(metric, overlap, gel, [test("Gel B 1%", "Gel A", 0.45, 0.4)])).toBe("Gel B 1% has the higher mean (200 against 18.0), but the samples overlap and the difference isn't clear.");
    expect(verdict(metric, overlap, gel, [test("Gel B 1%", "Gel A", 0.01, 0.6)])).toBe("Gel B 1% is higher than Gel A (200 against 18.0).");
    expect(verdict(metric, gel, high, [test("Gel B 1.5%", "Gel A", 0.01, 1)])).toBe("Every Gel B 1.5% sample is above every Gel A sample.");
    expect(verdict(metric, gel, low, [])).toBe("Gel B 0.5% has the higher mean (112 against 18.0). Not tested.");
    // a tie is not a higher mean
    const twin = group("Twin", 3, [10, 18, 26]);
    expect(verdict(metric, gel, twin, [test("Gel A", "Twin", 1, 0)])).toBe("Gel A and Twin have the same mean (18.0), and the samples overlap.");
    for (const v of [verdict(metric, high, gel, tests), verdict(metric, gel, low, [])]) {
      expect(v).not.toMatch(CLAIM);
      expect(v).not.toMatch(STYLE);
    }
  });

  it("states the three facts, δ read the way the pair is chosen, p before correction", () => {
    const facts = compareFacts(metric, gel, high, tests, { n: 18, ofRun: true });
    expect(facts).toEqual([
      { value: "18.0", label: "mean in Gel A, against 309 in Gel B 1.5%" },
      { value: "−1.00", label: "Cliff's δ of Gel A against Gel B 1.5%, the largest it can be: Gel B 1.5% higher, no sample overlaps" },
      { value: "q = 0.094", label: "p = 0.036 before the Benjamini–Hochberg correction over this run's 18 tests" },
    ]);
    // the same pair chosen the other way round: δ of the first chosen against the second
    expect(compareFacts(metric, high, gel, tests, { n: 18, ofRun: true })[1]!.value).toBe("+1.00");
    expect(plain(captionLine(tests.slice(0, 1)))).toBe("Gel B 1.5% vs Gel A · δ +1.00 · q = 0.094");
    expect(compareFacts(metric, overlap, gel, tests, { n: 1, ofRun: true })[1]!.label).toBe("Cliff's δ of Gel B 1% against Gel A: no clear tendency");
    expect(compareFacts(metric, overlap, gel, tests, { n: 1, ofRun: true })[2]!.label).toBe("p = 0.6 from a single test");
  });

  it("notes the floor small samples put on p, and lists the other pairs strongest first", () => {
    expect(smallSampleNote(high, gel)).toBe("3 samples against 3. The smallest p this test can reach is 0.1 before correction, so few samples limit what q can show.");
    const five = group("Five", 0, [1, 2, 3, 4, 5]);
    expect(smallSampleNote(five, five)).toBeNull();
    const rows = otherPairs([gel, low, high, overlap], tests, { a: "Gel A", b: "Gel B 1.5%" });
    expect(rows.map((r) => [r.a, r.phrase, r.q])).toEqual([
      ["Gel B 0.5%", "Gel B 0.5% higher in every sample", 0.13],
      ["Gel B 1%", "Little difference", 0.67],
    ]);
    // δ says A's samples tend higher, yet B's mean is higher (one large value): never "A higher on average" (r10 injection N2)
    const [a, b] = [group("A", 0, [5, 6, 7]), group("B", 1, [1, 2, 30])];
    const skew = otherPairs([a, b, gel], [test("A", "B", 0.5, 0.33)], { a: "A", b: "Gel A" });
    expect(skew.map((r) => r.phrase)).toEqual(["A tends higher"]);
    const plainly = otherPairs([group("A", 0, [5, 6, 9]), group("B", 1, [1, 2, 7]), gel], [test("A", "B", 0.5, 0.56)], { a: "A", b: "Gel A" });
    expect(plainly.map((r) => r.phrase)).toEqual(["A higher on average"]);
  });
});

describe("Plan sample size", () => {
  const curve = [3, 4, 5, 6, 7, 8].map((n, i) => ({ n, power: [0.05, 0.2, 0.55, 0.82, 0.9, 0.96][i]! }));

  it("reads the samples needed off the command's curve", () => {
    expect(planVerdict(curve, 0.8)).toBe("Six samples per condition would give about an 82\u00a0% chance of a clear result, if the difference is as large as the one measured.");
    expect(planVerdict(curve, 0.99)).toBe("Even 8 samples per condition would give only about a 96\u00a0% chance of a clear result, if the difference is as large as the one measured.");
    expect(planFacts(curve, 0.8, 4, 4)).toEqual([
      { value: "6", label: "samples per condition for 80\u00a0%" },
      { value: "8", label: "samples per condition for 95\u00a0%" },
      { value: "about 20\u00a0%", label: "chance now, with 4 samples each (± 2.5 points of 1,000 simulated experiments)" },
    ]);
    expect(planFacts(curve, 0.99, 4, 4)[0]!.value).toBe("over 8");
  });

  it("says a chance of 99 % or more as almost certain, never about a 100 % chance (walk-2 L4)", () => {
    const sure = [3, 4, 5].map((n, i) => ({ n, power: [0.4, 0.995, 1][i]! }));
    expect(planVerdict(sure, 0.8)).toBe("Four samples per condition would almost certainly (≥\u00a099\u00a0%) give a clear result, if the difference is as large as the one measured.");
  });

  it("says why the simulation could not run, naming the measure in words", () => {
    const lambda: MetricSpec = { column: "lambda_um", label: "Penetration constant λ", format: "number", help: "" };
    expect(planFailure("group 'Gel B 0.5%' has fewer than 2 measured values of lambda_um (n=1); a pilot needs at least 2 per group.", lambda)).toBe(
      "The simulation could not run: group 'Gel B 0.5%' has fewer than 2 measured values of penetration constant λ (n=1); a pilot needs at least 2 per group.",
    );
    expect(planFailure("", lambda)).toBe("The simulation could not run.");
    // every other column a reason names is in words too, never a raw column name
    expect(planFailure("group 'A' has fewer than 2 measured values of lambda_um (n=0), some_extra_count (n=0).", lambda)).not.toMatch(/some_extra_count/);
  });

  it("gives the chance now only for the sizes there are: none the exact test can't reach, none read at other sizes", () => {
    // 3 against 4: the exact test's smallest p is 0.057, so no clear result is possible now (as Compare says)
    expect(planFacts(curve, 0.8, 3, 4, 0.05)[2]).toEqual({ value: "0\u00a0%", label: "chance now: with 3 and 4 samples no test can reach p < 0.05" });
    // 5 against 6 could reach it, but the curve has no point at unequal sizes: nothing is claimed
    expect(planFacts(curve, 0.8, 5, 6, 0.05)).toHaveLength(2);
    // under this run's correction the bar is lower than any 4-against-4 p
    expect(planFacts(curve, 0.8, 4, 4, 0.05 / 18)[2]!.value).toBe("0\u00a0%");
  });

  it("starts at the run's own correction, across the run's own tests, and says what each choice corrects for", () => {
    const options = planCorrections({ n: 18, ofRun: true }, 3);
    expect(options.map((o) => [o.id, o.label])).toEqual([
      ["run", "As in this run (Benjamini–Hochberg, 18 tests)"],
      ["single", "None (a single test)"],
      ["measures", "Benjamini–Hochberg across 3 measures, this pair"],
    ]);
    expect(options[0]).toMatchObject({ alpha: 0.05 / 18, fdr: false });
    expect(options[0]!.meaning).toBe("q < 0.05 after the Benjamini–Hochberg correction over this run's 18 tests, which at worst (when no other test differs) means p < 0.0028");
    expect(options[1]).toMatchObject({ alpha: 0.05, fdr: false, meaning: "p < 0.05 in a single test" });
    expect(options[2]).toMatchObject({ alpha: 0.05, fdr: true });
    // a run of one test, or one that corrected nothing, starts at a single test
    expect(planCorrections({ n: 1, ofRun: true }, 1).map((o) => o.id)).toEqual(["single"]);
    // one test per measure (two conditions): across the measures is the run's own family, offered once
    expect(planCorrections({ n: 3, ofRun: true }, 3).map((o) => o.id)).toEqual(["run", "single"]);
    expect(planCorrections({ n: 0, ofRun: false }, 3)[0]!.id).toBe("single");
  });
});

describe("number words", () => {
  it("formats values, p, q and δ in one style", () => {
    expect(valueText(0.15, share)).toBe("15.0\u00a0%");
    expect(valueText(-2.5, { format: "number", unit: "µm" })).toBe("−2.50\u00a0µm");
    expect(valueText(1.68, { format: "fold" })).toBe("1.68\u00a0×");
    expect(statText(0.0935065)).toBe("0.094");
    expect(qText(0.0002)).toBe("q = 0.0002");
    expect(statText(7.59e-11)).toBe("7.6×10⁻¹¹");
    expect(statText(0)).toBe("< 10⁻¹⁵");
    expect(deltaText(-0.333)).toBe("−0.33");
    expect(deltaText(1)).toBe("+1.00");
    expect(testsOf([{ ...test("a", "b", 0.1, 0), metric: "auc", window: "0_100um" }], "auc_0_100um")).toHaveLength(1);
  });
});

describe("conditions with no value", () => {
  it("are named in the finding with the measure's reason", () => {
    const flat = (name: string) => ({ ...group(name, 3, []), nPrimary: 6 });
    const lambda: MetricSpec = { column: "lambda_um", label: "Penetration constant λ", format: "number", unit: "µm", help: "" };
    const text = findingSentence(lambda, [group("4 h", 0, [90, 95, 100]), group("12 h", 1, [200, 210, 220]), flat("24 h"), flat("72 h")], []);
    expect(text).toContain("24 h and 72 h have no accepted fit, so they are left out.");
    expect(text).not.toMatch(/;/);
    const density: MetricSpec = { column: "density_per_mm3", label: "Domains per mm³", format: "number", unit: "/mm³", help: "" };
    const empty = { ...group("All zero", 2, []), nPrimary: 2, noVolume: 2 };
    expect(findingSentence(density, [group("Normal", 0, [10, 12]), group("More", 1, [20, 22]), empty], [])).toContain("All zero has no usable volume, so it is left out.");
  });
});

describe("a right-censored measure (λ longer than the stack)", () => {
  const lambda: MetricSpec = { column: "lambda_um", label: "Penetration constant λ", unit: "µm", format: "number", help: "" };
  const c1 = group("Cond 1", 0, [20, 22, 24]);
  const c5: StripGroup = { ...group("Cond 5", 4, [88]), nPrimary: 3, missing: 2, censoredAbove: 2, censorBound: 92 };
  const c7: StripGroup = { ...group("Cond 7", 6, []), nPrimary: 3, missing: 3, censoredAbove: 3, censorBound: 92 };
  const groups = [c1, c5, c7];

  it("never names a highest condition, and says the censored values lie beyond the stack, not missing", () => {
    const s = findingSentence(lambda, groups, []);
    expect(s).not.toMatch(/^Highest in/);
    expect(s).toContain("which condition is highest is not known");
    expect(s).toMatch(/3 of 3 Cond 7 samples \(> 92\.0\sµm\)/);
    expect(s).toContain("right-censored, not missing");
    expect(s).not.toContain("left out"); // Cond 7 is censored, not unmeasured
    expect(gist(groups, [test("Cond 1", "Cond 5", 0.01, -1)])).toBe("Beyond the depths sampled in Cond 5 and Cond 7");
  });

  it("with one condition measured and the other beyond the stack, says the other's bound and points to the AUC", () => {
    const coral: StripGroup = { ...group("Gel A-Coral", 1, []), nPrimary: 2, missing: 2, censoredAbove: 2, censorBound: 475 };
    const s = findingSentence(lambda, [group("Gel A", 0, [80, 82, 84]), coral], []);
    expect(s).toMatch(/^Mean 82\.0\sµm in Gel A, from 3 samples\. Gel A-Coral has no measured value to compare it with\. The value lies beyond the depths sampled in 2 of 2 Gel A-Coral samples \(> 475\sµm\)/);
    expect(s).toContain("Compare the AUC");
    expect(s).not.toContain("Nothing to compare it with");
  });

  it("says so even when no condition has a measured value", () => {
    expect(findingSentence(lambda, [c7], [])).toContain("No sample has a value for this measure. The value lies beyond the depths sampled in 3 of 3 Cond 7 samples");
  });
});

describe("conditions named by a number", () => {
  const one = group("1", 6, [10, 18, 26]);
  const two = group("2", 2, [250, 309, 368]);

  it("are said as conditions, in every generated sentence, never as bare numbers", () => {
    expect(verdict(metric, one, two, [test("2", "1", 0.01, 1)])).toBe("Every condition 2 sample is above every condition 1 sample.");
    expect(verdict(metric, one, two, [test("2", "1", 0.3, 1)])).toBe("Every condition 2 sample is above every condition 1 sample, but with 3 samples each the difference isn't clear.");
    expect(verdict(metric, one, two, [])).toBe("Condition 2 has the higher mean (309 against 18.0). Not tested.");
    expect(gist([one, two], [test("2", "1", 0.01, 1)])).toBe("Higher in condition 2");
    expect(findingSentence(metric, [one, two], [test("2", "1", 0.01, 1)])).toContain("Higher mean in condition 2 (309) than in condition 1 (18.0)");
  });

  it("keep a name with letters as written, in any script, and read digits of any script as a number", () => {
    expect(verdict(metric, gel, overlap, [test("Gel B 1%", "Gel A", 0.01, 0.6)])).toBe("Gel B 1% is higher than Gel A (200 against 18.0).");
    const ja = group("対照", 6, [10, 18, 26]);
    const ar = group("٢", 2, [250, 309, 368]);
    expect(verdict(metric, ja, ar, [test("٢", "対照", 0.01, 1)])).toBe("Every condition ٢ sample is above every 対照 sample.");
    expect(verdict(metric, ja, group("ｄ", 2, [250, 309, 368]), [])).toMatch(/^ｄ has the higher mean/);
  });
});

describe("a panel's sentences with a name written right to left", () => {
  it("isolate the name, so the value after it stays on its side", () => {
    const name = "הידרוג'ל 10%";
    const sentence = findingSentence(share, [group(name, 0, [1, 2, 3]), group("Gel", 1, [5, 6, 7])], []);
    expect(sentence).toContain(`\u2068${name}\u2069 (`);
    expect(shortName("Gel 2 mm")).toBe("Gel 2 mm");
  });
});

describe("a simulated chance's error (r13 walk-6 L21)", () => {
  it("says every or no simulated experiment found it, never ± 0.0 points", () => {
    expect(simulationError(1)).toBe("found in all of 1,000 simulated experiments");
    expect(simulationError(0)).toBe("found in none of 1,000 simulated experiments");
    expect(simulationError(0.2)).toBe("± 2.5 points of 1,000 simulated experiments");
  });
});
