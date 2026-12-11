import { bareValue, columnBand, countLines, dotScales, journalSides, tickText } from "./dotScales";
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
    expect(countLines(g(3, 1), false)).toEqual(["3 samples", "+1 extra"]);
    expect(countLines(g(4, 0, 1), false)).toEqual(["4 of 5 samples", "1 no value"]);
    expect(countLines(g(1, 2, 2), false, "no accepted fit")).toEqual(["1 of 3 samples", "+2 extra", "2 no accepted fit"]);
    // extra fields that stop short of a depth window are left out of it, and said so
    expect(countLines({ ...g(2, 1), short: 3 }, false)).toEqual(["2 samples", "+1 extra", "3 extra stop short"]);
    // a value beyond the depths sampled is censored at its bound, not a failed fit
    expect(countLines({ ...g(1, 0, 3), censoredAbove: 2, censorBound: 92.04 }, false, "no accepted fit")).toEqual(["1 of 4 samples", "2 > 92 µm (right-censored)", "1 no accepted fit"]);
    expect(countLines({ ...g(0, 0, 2), censoredAbove: 2, censorBound: null }, false, "no accepted fit")).toEqual(["0 of 2 samples", "2 > the stack (right-censored)"]);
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
    expect(bareValue(1.834, "fold")).toBe("1.83");
    expect(bareValue(0.211, "percent")).toBe("21.1");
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
