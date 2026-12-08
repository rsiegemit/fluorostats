import { windowLabelOf, windowTitle } from "./windows";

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
