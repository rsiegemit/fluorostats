import { formatWindows, parseWindows, windowLabelOf, windowProblem, windowTitle } from "./windows";

describe("windowProblem (words for manifest.window_problems)", () => {
  it("rewords each window problem the server reports", () => {
    expect(windowProblem("auc_windows_um entry 'deep' must be 'full' or a [z0, z1] pair of numbers; auc_windows_um is …")).toBe(
      "'deep' is not a depth range: write each range as 0-100 (in µm) or full.",
    );
    expect(windowProblem("auc_windows_um must be a list of [z0, z1] pairs (µm) and/or 'full', e.g. [[0, 100], 'full']; got []")).toMatch(/at least one depth range/);
    expect(windowProblem("AUC window [200, 100] must be [z0, z1] with 0 <= z0 < z1 (µm)")).toBe(
      "The depth range 200–100 µm must start at 0 or deeper and end deeper than it starts.",
    );
    expect(windowProblem("AUC window 0_100um is given more than once; each window must be distinct")).toBe("The depth range 0–100 µm is given more than once.");
  });

  it("leaves other problems alone", () => {
    expect(windowProblem("channel must be a non-negative integer, got -1")).toBeNull();
  });
});

describe("parseWindows / formatWindows", () => {
  it("reads ranges as a biologist types them", () => {
    expect(parseWindows("0-100, 0–200 µm, 0 to 384um, Full")).toEqual([[0, 100], [0, 200], [0, 384], "full"]);
    expect(parseWindows(" 12.5-1e3 ,, ")).toEqual([[12.5, 1000]]);
  });

  it("keeps what it cannot read, for the server to name", () => {
    expect(parseWindows("0-100, deep")).toEqual([[0, 100], "deep"]);
    expect(parseWindows("")).toEqual([]);
  });

  it("formats the catalog's windows and round-trips them", () => {
    const windows = [[0, 100], [0, 200], "full"];
    expect(formatWindows(windows)).toBe("0–100, 0–200, full");
    expect(parseWindows(formatWindows(windows))).toEqual(windows);
    expect(formatWindows(null)).toBe("");
  });
});

describe("windowTitle (mirrors depth.window_title)", () => {
  it("titles the labels a run writes", () => {
    expect(windowTitle("full")).toBe("full depth");
    expect(windowTitle("0_100um")).toBe("0–100 µm");
    expect(windowTitle("12.5_200um")).toBe("12.5–200 µm");
    expect(windowTitle("-5_0.25um")).toBe("-5–0.25 µm");
  });

  it("formats as Python's %g: six significant digits, exponent from 1e6", () => {
    expect(windowTitle("0_1234567um")).toBe("0–1.23457e+06 µm");
    expect(windowTitle("0_123456.7um")).toBe("0–123457 µm");
    expect(windowTitle("0.00001_1um")).toBe("1e-05–1 µm");
  });

  it("leaves text that is not a window label as it is", () => {
    expect(windowTitle("odd_window")).toBe("odd_window");
  });
});

describe("windowLabelOf", () => {
  it("reads recorded window specs and labels", () => {
    expect(windowLabelOf([0, 100])).toBe("0_100um");
    expect(windowLabelOf("full")).toBe("full");
    expect(windowLabelOf(["full"])).toBe("full");
    expect(windowLabelOf("0_200um")).toBe("0_200um");
    expect(windowLabelOf({ a: 1 })).toBeNull();
  });
});
