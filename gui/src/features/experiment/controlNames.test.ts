// The control condition, found by name in any language or at the zero of a dose or time series; asked for when none is.
import type { Condition } from "./model";
import { controlQuestion, isControlName, withControl } from "./fill";

const cond = (name: string): Condition => ({ id: name, name, color: 0, blanks: [], stacks: [] });
const controlOf = (names: string[]) => withControl(names.map(cond), "/d").control;

describe("the control condition", () => {
  it("is named so in many ways and languages", () => {
    for (const n of ["Control", "ctrl", "untreated cells", "Vehicle", "mock", "Sham", "DMSO", "PBS", "WT", "wild type", "Wild-type", "Kontrolle", "contrôle", "对照组", "対照", "コントロール"])
      expect(isControlName(n), n).toBe(true);
    for (const n of ["Controlled release", "Treated", "KO1", "WTX", "Staurosporine"]) expect(isControlName(n), n).toBe(false);
  });

  it("is the one so named, else the zero of a series, else none", () => {
    expect(controlOf(["KO", "WT"])).toBe("WT");
    expect(controlOf(["10 nM", "0 nM", "1 µM"])).toBe("0 nM");
    expect(controlOf(["t=24", "t=0"])).toBe("t=0");
    expect(controlOf(["Day 1", "Day 5"])).toBeNull();
    expect(controlOf(["WT", "DMSO", "Drug"])).toBeNull(); // two say so: never guessed
  });

  it("is read from the last part of a condition of nested folders", () => {
    expect(controlOf(["batch A › Drug X", "batch A › Control"])).toBe("batch A › Control");
    // the folder above saying so names no condition
    expect(controlOf(["Control set › Drug X", "Control set › Drug Y"])).toBeNull();
  });

  it("is asked for when no condition says it is", () => {
    expect(controlQuestion(withControl(["Day 1", "Day 5"].map(cond), "/d"))).toBe(
      "No condition is named as the control (such as Control, WT, vehicle or 0 nM): choose one under Control condition to read the others against it and draw it in grey, or leave none.",
    );
    expect(controlQuestion(withControl(["Control", "Drug"].map(cond), "/d"))).toBeNull();
    expect(controlQuestion(withControl(["Alone"].map(cond), "/d"))).toBeNull();
  });
});
