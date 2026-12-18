import { atAlpha, basename, listed, namesApart, belowAlpha, commonFolder, dirname, fmtBytes, fmtDuration, fmtFold, fmtStat, fileStem, fmtMeasure, fmtNumber, fmtPercent, fmtSig, fmtValue, isFiniteNumber, asFinite, count, countWord, MISSING, numberWord, realMinus, rootOf, sig3, stopped, trimSep, unitAfter, within } from "./format";

describe("one p and q style everywhere", () => {
  it("writes two significant figures in decimals, scientific only below 1×10⁻⁴ with its second figure kept", () => {
    expect(fmtStat(0.0012)).toBe("0.0012");
    expect(fmtStat(0.5)).toBe("0.5");
    expect(fmtStat(0.0001)).toBe("0.0001");
    expect(fmtStat(0.00058)).toBe("0.00058");
    expect(fmtStat(2e-5)).toBe("2.0×10⁻⁵");
    expect(fmtStat(7.59e-11)).toBe("7.6×10⁻¹¹");
    expect(fmtStat(0)).toBe("< 10⁻¹⁵");
    expect(fmtStat(null)).toBe("—");
  });
  it("never rounds a p or q onto or across the clear level 0.05: a clear one reads below it, an unclear one above it (r13 corr R1)", () => {
    expect(fmtStat(0.0499)).toBe("0.0499");
    expect(fmtStat(0.0498834)).toBe("0.0499");
    expect(fmtStat(0.04995)).toBe("0.04995");
    expect(fmtStat(0.049999)).toBe("0.049999");
    expect(fmtStat(0.0501)).toBe("0.0501");
    expect(fmtStat(0.0504)).toBe("0.0504");
    expect(fmtStat(0.0512)).toBe("0.051");
    expect(fmtStat(0.05)).toBe("0.05");
    expect(fmtStat(0.0494)).toBe("0.049");
  });
  it("reads a q of exactly 0.05, however floating point stores it, as the level itself and not clear (r14 corr H-A)", () => {
    // Benjamini–Hochberg of p = 1/70 over 7 measures at rank 2
    const q = ((1 / 70) * 7) / 2;
    expect(q).toBeLessThan(0.05);
    expect(atAlpha(q)).toBe(true);
    expect(belowAlpha(q)).toBe(false);
    expect(fmtStat(q)).toBe("0.05");
    expect(belowAlpha(0.0499)).toBe(true);
    expect(belowAlpha(0.0501)).toBe(false);
    expect(belowAlpha(0.01, 0.01)).toBe(false);
  });
  it("rounds a whole-number mean to three figures as any other, a count kept exact (r13 corr L6)", () => {
    expect(fmtSig(216005, undefined, false)).toBe("216,000");
    expect(fmtSig(210443.5, undefined, false)).toBe("210,000");
    expect(fmtSig(3581)).toBe("3,581");
  });
  it("draws no other level, so a p near 0.01 or 0.001 keeps its two figures", () => {
    expect(fmtStat(0.00996)).toBe("0.01");
    expect(fmtStat(0.000996)).toBe("0.001");
    expect(fmtStat(0.0101)).toBe("0.01");
  });
});

describe("format", () => {
  it("rounds to three significant figures as a number, its trailing zeros gone (sig3)", () => {
    expect([sig3(1234.5), sig3(0.012345), sig3(1.2), sig3(-98765)]).toEqual([1230, 0.0123, 1.2, -98800]);
  });
  it("formats numbers, percents and folds", () => {
    expect(fmtNumber(1234.5)).toBe("1,235");
    expect(fmtNumber(0.12345)).toBe("0.123");
    expect(fmtNumber(Number.NaN)).toBe("—");
    expect(fmtPercent(0.1349)).toBe("13.5 %");
    expect(fmtFold(1.8612)).toBe("1.86×");
  });
  it("gives a measured value three significant figures, trailing zeros kept, so values side by side share one rule", () => {
    expect([39.02, 48.12, -0.54, 0.383, 199.34, 1234.5].map((v) => fmtValue(v))).toEqual(["39.0", "48.1", "-0.540", "0.383", "199", "1,235"]);
    // a whole number (a count, a rank statistic) stays whole; given decimals are kept too
    expect([fmtValue(25), fmtValue(0.5, 2), fmtValue(Number.NaN)]).toEqual(["25", "0.50", "—"]);
    // a measurement that lands on a whole number still shows its three figures
    expect([fmtMeasure(39), fmtMeasure(250), fmtMeasure(null)]).toEqual(["39.0", "250", "—"]);
    expect([fmtPercent(0.13, 1, true), fmtFold(1.8, 2, true)]).toEqual(["13.0 %", "1.80×"]);
    // a small negative value that rounds to zero is zero, not "-0.000"
    expect([fmtValue(-0.00004), fmtNumber(-0.0001), fmtValue(-0.0004, 2)]).toEqual(["0.000", "0", "0.00"]);
  });
  it("formats sizes, durations and paths", () => {
    expect(fmtBytes(1_234_000_000)).toBe("1.2 GB");
    expect(fmtDuration(8.24)).toBe("8.2 s");
    expect(fmtDuration(185)).toBe("3 min 05 s");
  });
  it("never shows 60 seconds in a duration", () => {
    expect(fmtDuration(119.6)).toBe("2 min 00 s");
    expect(fmtDuration(119.4)).toBe("1 min 59 s");
    expect(fmtDuration(59.97)).toBe("1 min 00 s");
    expect(fmtDuration(59.94)).toBe("59.9 s");
    expect(fmtDuration(3599.5)).toBe("60 min 00 s");
    expect(fmtDuration(null)).toBe("—");
  });
  it("formats paths", () => {
    expect(basename("/a/b/c.oib")).toBe("c.oib");
    expect(listed(["a", "b", "c"])).toBe("a, b and c");
    expect(listed([".tif", ".lif", ".czi"], "or")).toBe(".tif, .lif or .czi");
    // a name two files share is told apart by its folder (r15 walk R3)
    expect(namesApart(["/d/A/pic.bmp", "/d/B/pic.bmp", "/d/B/other.bmp"])).toEqual(["A/pic.bmp", "B/pic.bmp", "other.bmp"]);
    // so is one named like a file among `among` (the stacks kept in the run), which is not itself listed (r33 real-data N-1)
    expect(namesApart(["/d/A/pic.bmp", "/d/B/other.bmp"], ["/d/C/pic.bmp", "/d/B/other.bmp", "/d/C/more.bmp"])).toEqual(["A/pic.bmp", "other.bmp"]);
    expect(dirname("/a/b/c.oib")).toBe("/a/b");
    expect(commonFolder(["/d/exp/Glass/1.oib", "/d/exp/Agar/2.oib"])).toBe("/d/exp");
    expect(commonFolder(["/d/exp/Glass/1.oib"])).toBe("/d/exp/Glass");
    expect(commonFolder([])).toBeNull();
    expect(commonFolder(["/a/1.tif", "/b/2.tif"])).toBeNull();
  });

  it("drops the extension, OME-TIFF included, keeping any folder", () => {
    expect(fileStem("dextran 1.oib")).toBe("dextran 1");
    expect(fileStem("x.ome.tif")).toBe("x");
    expect(fileStem(basename("/a/Agar 1.5%/s 1.tif"))).toBe("s 1");
    expect(fileStem("figures/Glass_2_qc.png")).toBe("figures/Glass_2_qc");
    expect(fileStem("Agar 1.5%")).toBe("Agar 1.5%");
  });

  it("guards finite numbers", () => {
    expect([1, 0, Number.NaN, Infinity, "3", null, undefined].map(isFiniteNumber)).toEqual([true, true, false, false, false, false, false]);
    expect(asFinite(2.5)).toBe(2.5);
    expect(asFinite(Number.NaN)).toBeNull();
  });
});

describe("one table of numbers in words", () => {
  it("writes up to ten in words and larger counts in digits, alike at a sentence's start and inside it", () => {
    expect([0, 2, 10, 11, 12].map(numberWord)).toEqual(["no", "two", "ten", "11", "12"]);
    expect([0, 1, 10, 12].map(countWord)).toEqual(["No", "One", "Ten", "12"]);
    expect([count(1, "stack"), count(3, "extra field"), count(10, "stack", undefined, true), count(1, "copy", "copies", true)]).toEqual(["1 stack", "3 extra fields", "ten stacks", "one copy"]);
  });
});

describe("one real minus", () => {
  it("writes U+2212 for a negative value and no sign for one that rounds to zero", () => {
    expect(["-0.079", "-0.00", "-0", "0.5", "-12,300"].map(realMinus)).toEqual(["−0.079", "0.00", "0", "0.5", "−12,300"]);
  });
});

describe("one missing-value mark", () => {
  it("is what every formatter gives for no value, and it takes no unit", () => {
    expect([fmtNumber(null), fmtValue(Number.NaN), fmtStat(undefined), fmtPercent(null)]).toEqual([MISSING, MISSING, MISSING, MISSING]);
    expect([unitAfter("12.3", "µm"), unitAfter(MISSING, "µm"), unitAfter("4", null)]).toEqual(["12.3 µm", MISSING, "4"]);
  });
});

describe("one list join, whose items never run into each other", () => {
  it("joins plain items with commas and the word", () => {
    expect([listed([]), listed(["a"]), listed(["a", "b"]), listed(["a", "b", "c"]), listed(["a", "b", "c"], "or")]).toEqual(["", "a", "a and b", "a, b and c", "a, b or c"]);
  });

  it("puts a serial comma after an item that holds 'and', and semicolons between items that hold commas", () => {
    expect(listed(["volume", "length and branching", "uniformity (5 × 5 tiles, mean)"])).toBe("volume, length and branching, and uniformity (5 × 5 tiles, mean)");
    expect(listed(["tests, with δ and correction", "Welch's t-tests, with a CI"])).toBe("tests, with δ and correction; and Welch's t-tests, with a CI");
    expect(listed(["AUC, 0–50 µm", "AUC, 0–100 µm", "λ"])).toBe("AUC, 0–50 µm; AUC, 0–100 µm; and λ");
    // two names with commas of their own and no "and" read plainly
    expect(listed(["AUC, 0–50 µm", "AUC, 0–100 µm"])).toBe("AUC, 0–50 µm and AUC, 0–100 µm");
  });
});

describe("one rule for a path inside a folder, with either separator", () => {
  it("holds a folder's own path and everything under it, never a sibling that shares its name's start", () => {
    expect(within("/d/A/s.tif", "/d")).toBe(true);
    expect(within("/d", "/d/")).toBe(true);
    expect(within("/data/s.tif", "/d")).toBe(false);
    expect(within("/d/s.tif", "/")).toBe(true);
  });

  it("reads a Windows server's paths as the same rule does a POSIX one", () => {
    expect(within("C:\\d\\A\\s.tif", "C:\\d")).toBe(true);
    expect(within("C:\\d\\A\\s.tif", "C:\\d\\A\\")).toBe(true);
    expect(within("C:\\data\\s.tif", "C:\\d")).toBe(false);
    expect(within("C:\\d\\s.tif", "C:\\")).toBe(true);
    expect(within("D:\\d\\s.tif", "C:\\")).toBe(false);
  });

  it("trims trailing separators but keeps a root, and finds the deepest root holding a path", () => {
    expect([trimSep("/d/"), trimSep("C:\\d\\"), trimSep("/"), trimSep("\\")]).toEqual(["/d", "C:\\d", "/", "\\"]);
    expect(rootOf("C:\\d\\A\\s.tif", ["C:\\", "C:\\d", "D:\\d"])).toBe("C:\\d");
    expect(rootOf("/x/s.tif", ["/d"])).toBeNull();
  });
});

describe("a server's words as the start of a sentence", () => {
  // a refusal ends with its own stop ("…that folder."), and the notice that quotes it adds its next sentence
  it("end with one stop, never two", () => {
    expect(stopped("“x” is outside the folders it may read (“a”). To read it, start fluorostats gui with --root and that folder.")).toBe(
      "“x” is outside the folders it may read (“a”). To read it, start fluorostats gui with --root and that folder.",
    );
    expect(stopped("could not be read")).toBe("could not be read.");
    expect(stopped("Is it there?")).toBe("Is it there?");
    expect(stopped("no table here. ")).toBe("no table here.");
  });
});
