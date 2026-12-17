import { chartNumbers, columnBand, countLines, dotScales, journalSides, meanText, tickText } from "./dotScales";
import type { StripGroup } from "../summaryModel";

const g = (n: number, nAux = 0, missing = 0): StripGroup => ({ name: "A", series: 0, points: [], mean: 1, n, nPrimary: n + missing, nAux, missing });

describe("a share's axis (r9 aesthetic A16)", () => {
  it("starts at 0 %, never at the smallest value's round number", () => {
    const pts = (vs: number[]): StripGroup => ({ name: "A", series: 0, points: vs.map((value) => ({ label: "s", value, aux: false })), mean: vs[0]!, n: vs.length, nPrimary: vs.length, nAux: 0, missing: 0 });
    const m = { top: 10, right: 10, bottom: 10, left: 10 };
    expect(dotScales([pts([0.31, 0.42])], "percent", 300, 200, m).y.domain()[0]).toBe(0);
    expect(dotScales([pts([310, 420])], "number", 300, 200, m).y.domain()[0]).toBeGreaterThan(0);
  });

  it("never zooms near-equal values into ticks of the third decimal (carry-over dext r7#24)", () => {
    const pts = (vs: number[]): StripGroup => ({ name: "A", series: 0, points: vs.map((value) => ({ label: "s", value, aux: false })), mean: vs[0]!, n: vs.length, nPrimary: vs.length, nAux: 0, missing: 0 });
    const [lo, hi] = dotScales([pts([59.001, 59.009])], "number", 300, 200, { top: 10, right: 10, bottom: 10, left: 10 }).y.domain() as [number, number];
    expect(hi - lo).toBeGreaterThan(1);
  });
});

describe("what each condition's count counts", () => {
  it("names samples, then on short lines of their own the control, the extra fields and the samples without a value", () => {
    expect(countLines(g(3), false)).toEqual(["3 samples"]);
    expect(countLines(g(3), true)).toEqual(["control", "3 samples"]);
    // a condition whose name is the word says it once, as the name (design r1b L6)
    expect(countLines({ ...g(3), name: "Control" }, true)).toEqual(["3 samples"]);
    expect(countLines({ ...g(3), name: " control " }, true)).toEqual(["3 samples"]);
    expect(countLines({ ...g(3), name: "Control, 0.5 %" }, true)).toEqual(["control", "3 samples"]);
    expect(countLines(g(3, 1), false)).toEqual(["3 samples", "+1 extra"]);
    expect(countLines(g(4, 0, 1), false)).toEqual(["4 of 5 samples", "1 no value"]);
    expect(countLines(g(1, 2, 2), false, "no accepted fit")).toEqual(["1 of 3 samples", "+2 extra", "2 no accepted fit"]);
    // extra fields that stop short of a depth window are left out of it, and said so
    expect(countLines({ ...g(2, 1), short: 3 }, false)).toEqual(["2 samples", "+1 extra", "3 extra stop short"]);
    // a value beyond the depths sampled is censored at its bound, not a failed fit
    expect(countLines({ ...g(1, 0, 3), censoredAbove: 2, censorBound: 92.04 }, false, "no accepted fit")).toEqual(["1 of 4 samples", "2 > 92 µm (right-censored)", "1 no accepted fit"]);
    expect(countLines({ ...g(0, 0, 2), censoredAbove: 2, censorBound: null }, false, "no accepted fit")).toEqual(["0 of 2 samples", "2 > the stack (right-censored)"]);
    // stacks of different depths: beyond their own depths, never a range read as one bound (r13 walk-2 L16)
    expect(countLines({ ...g(0, 0, 3), censoredAbove: 3, censorBound: 139.2, censorBoundTop: 475.2 }, false)[1]).toBe("3 beyond their stacks' depths, 139–475 µm (right-censored)");
    // no usable volume is said as that, not as a value missing for no reason
    expect(countLines({ ...g(0, 0, 3), noVolume: 3 }, false)).toEqual(["0 of 3 samples", "3 no usable volume"]);
    expect(countLines({ ...g(1, 0, 2), noVolume: 1 }, false)).toEqual(["1 of 3 samples", "1 no usable volume", "1 no value"]);
  });

  it("counts a time-lapse's time points counted as samples as time points of their files (r10 correctness L3)", () => {
    expect(countLines({ ...g(10), files: 2 }, false)).toEqual(["10 time points of 2 files"]);
    expect(countLines({ ...g(5), files: 1 }, false)).toEqual(["5 time points of 1 file"]);
    expect(countLines({ ...g(4, 0, 1), files: 1 }, false)).toEqual(["4 of 5 time points of 1 file", "1 no value"]);
  });
});

describe("the dot chart's value axis", () => {
  const at = (values: number[]): StripGroup => ({ name: "A", series: 0, points: values.map((value, i) => ({ label: `a${i}`, value, aux: false })), mean: values[0]!, n: values.length, nPrimary: values.length, nAux: 0, missing: 0 }) as StripGroup;
  const m = { top: 10, right: 10, bottom: 10, left: 10 };
  it("stops a share at 100 %, never 120 %", () => {
    expect(dotScales([at([0.5, 0.97, 1])], "percent", 300, 200, m).y.domain()[1]).toBe(1);
    // a number is padded and rounded as it is
    expect(dotScales([at([50, 97, 100])], "number", 300, 200, m).y.domain()[1]).toBeGreaterThan(100);
  });
});

describe("the dot chart's numbers", () => {
  it("leave the unit to the panel's head: no × or % on a tick or beside a mean", () => {
    expect(tickText(1.8, "fold", 1)).toBe("1.8");
    expect(tickText(0.4, "percent", 0)).toBe("40");
    expect(tickText(-200, "number", 0)).toBe("−200");
    expect(meanText({ mean: 1.834, points: [] }, "fold")).toBe("1.83");
    expect(meanText({ mean: 0.211, points: [] }, "percent")).toBe("21.1");
  });
});

describe("one notation and one precision per chart (D7: aes A8/A15, walk-5 L7, walk-2 L6/M6)", () => {
  const grp = (name: string, values: number[]): StripGroup => ({ name, series: 0, points: values.map((value, i) => ({ label: `${name} ${i}`, value, aux: false })), mean: values.reduce((a, v) => a + v, 0) / values.length, n: values.length, nPrimary: values.length, nAux: 0, missing: 0 });

  it("writes every mean of a chart to three significant figures, as the headline writes it (r14 walk-2 L-e)", () => {
    const groups = [grp("A", [6.5, 6.9]), grp("B", [14.6, 14.8]), grp("C", [9.9, 10.1])];
    const n = chartNumbers(groups, "number");
    expect(groups.map((g) => meanText(g, "number", n))).toEqual(["6.70", "14.7", "10.0"]);
    // a full-depth AUC of 304 beside 92.8: never "93" beside a headline's "92.8"
    const auc = [grp("A", [300, 308]), grp("B", [92.6, 93])];
    expect(auc.map((g) => meanText(g, "number", chartNumbers(auc, "number")))).toEqual(["304", "92.8"]);
  });

  it("gives counts' means one decimal when any is a fraction, none when all are whole", () => {
    const counts = [grp("A", [10, 10]), grp("B", [6, 7]), grp("C", [11, 11])];
    expect(counts.map((g) => meanText(g, "number", chartNumbers(counts, "number")))).toEqual(["10.0", "6.5", "11.0"]);
    const whole = [grp("A", [10, 10]), grp("B", [6, 6])];
    expect(whole.map((g) => meanText(g, "number", chartNumbers(whole, "number")))).toEqual(["10", "6"]);
    // past 100, three significant figures as every other mean (r15 quant walk S12)
    const many = [grp("A", [2105, 2106]), grp("B", [996, 997])];
    expect(many.map((g) => meanText(g, "number", chartNumbers(many, "number")))).toEqual(["2,110", "997"]);
    expect(meanText(grp("A", [2105, 2106]), "number")).toBe("2,110");
    // a mean that lands on a whole number is rounded as the others, never "17,212" beside "12,400" (r29 real-data N2)
    const lands = [grp("A", [12_401, 12_402]), grp("B", [17_211, 17_213]), grp("C", [11_700, 11_701])];
    expect(lands.map((g) => meanText(g, "number", chartNumbers(lands, "number")))).toEqual(["12,400", "17,200", "11,700"]);
    expect(meanText(grp("B", [17_211, 17_213]), "number")).toBe("17,200");
    const wholes = [grp("A", [12_400, 12_400]), grp("B", [17_211, 17_213])];
    expect(wholes.map((g) => meanText(g, "number", chartNumbers(wholes, "number")))).toEqual(["12,400", "17,200"]);
  });

  it("writes a chart of large values in one compact notation, its ticks and means alike", () => {
    const groups = [grp("A", [367_000.5, 368_541.3]), grp("B", [51_000.2, 51_396.6]), grp("C", [1_140_000.1, 1_160_000.3])];
    const sc = dotScales(groups, "number", 300, 200, { top: 10, right: 10, bottom: 10, left: 40 });
    // one prefix for the panel, never a value below 1 with it: thousands, since 51,200 and the first tick are below a million (r12 walk-2 L22)
    expect(sc.numbers.suffix).toBe("k");
    const means = groups.map((g) => meanText(g, "number", sc.numbers));
    // past 999 k a value is written in millions, never "1,150 k" (r13 walk-6 M6)
    expect(means).toEqual(["368\u00a0k", "51.2\u00a0k", "1.15\u00a0M"]);
    const ticks = sc.ticks.map((t) => tickText(t, "number", sc.decimals, sc.numbers));
    expect(ticks.every((t) => t === "0" || /\u00a0[kM]$/.test(t))).toBe(true); // zero is "0", never "0 k"
    expect(ticks.filter((t) => t.endsWith("M"))).toEqual(sc.ticks.filter((t) => t >= 1e6).map((t) => `${t / 1e6}\u00a0M`));
    // millions when every mean and the first tick reach one
    const big = [grp("A", [3_000_000, 3_200_000]), grp("B", [8_000_000, 8_400_000])];
    const bs = dotScales(big, "number", 300, 200, { top: 10, right: 10, bottom: 10, left: 40 });
    expect(big.map((g) => meanText(g, "number", bs.numbers))).toEqual(["3.10\u00a0M", "8.20\u00a0M"]);
    expect(bs.ticks.filter((t) => t > 0).every((t) => t >= 1e6)).toBe(true);
    const k = [grp("A", [367_000.5, 368_541.3]), grp("B", [51_000.2, 51_396.6])];
    expect(k.map((g) => meanText(g, "number", chartNumbers(k, "number")))).toEqual(["368\u00a0k", "51.2\u00a0k"]);
  });
});

describe("the journal chart's one layout", () => {
  it("sets the screen's and a figure's text and gutters, which the chart and the figure's width chooser share", () => {
    expect(journalSides(null)).toEqual({ em: 11, namePx: 12, left: 44, right: 12 });
    const fig = journalSides(10);
    expect(fig.left).toBeCloseTo(56);
    expect(fig.namePx).toBeCloseTo(10.8);
    expect(columnBand(268, 2, fig)).toBeCloseTo(100);
    expect(columnBand(100, 0, fig)).toBeCloseTo(32);
  });
});

describe("a row's censored samples (walk-5 L18)", () => {
  it("are one arrow from the shallowest known bound, or the stack's end when none is known", async () => {
    const { rowArrow } = await import("./JournalRows");
    expect(rowArrow([])).toBeNull();
    expect(rowArrow([475, 480, null, 470])).toEqual({ bound: 470 });
    expect(rowArrow([null, null])).toEqual({ bound: null });
  });
});

describe("a chart past a million (r13 aes N8)", () => {
  const g = (mean: number) => ({ name: String(mean), series: 0, points: [{ label: "s", value: mean, aux: false }], mean, n: 1, nPrimary: 1, nAux: 0, missing: 0 }) as StripGroup;
  it("writes millions down to 0.1 M, never 1,149 k on a 1,500 k axis", () => {
    const groups = [g(1_149_000), g(612_000)];
    const n = chartNumbers(groups, "number");
    expect(n.suffix).toBe("M");
    expect(meanText(groups[0]!, "number", n)).toBe("1.15\u00a0M");
  });
  it("keeps thousands while a mean is below 0.1 M", () => {
    expect(chartNumbers([g(1_149_000), g(80_000)], "number").suffix).toBe("k");
  });
});
