import { basename, commonFolder, dirname, fmtBytes, fmtDuration, fmtFold, fmtNumber, fmtPercent, fmtUnit } from "./format";

describe("format", () => {
  it("formats numbers, percents, folds and units", () => {
    expect(fmtNumber(1234.5)).toBe("1,235");
    expect(fmtNumber(0.12345)).toBe("0.123");
    expect(fmtNumber(Number.NaN)).toBe("—");
    expect(fmtPercent(0.1349)).toBe("13.5 %");
    expect(fmtFold(1.8612)).toBe("1.86×");
    expect(fmtUnit(37.04, "µm")).toBe("37 µm");
    expect(fmtUnit(null, "µm")).toBe("—");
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
    expect(dirname("/a/b/c.oib")).toBe("/a/b");
    expect(commonFolder(["/d/exp/GelMA/1.oib", "/d/exp/ALMA/2.oib"])).toBe("/d/exp");
    expect(commonFolder(["/d/exp/GelMA/1.oib"])).toBe("/d/exp/GelMA");
    expect(commonFolder([])).toBeNull();
    expect(commonFolder(["/a/1.tif", "/b/2.tif"])).toBeNull();
  });
});
