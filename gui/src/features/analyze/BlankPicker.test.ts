import { describe, expect, it } from "vitest";
import { blankHelp } from "./BlankPicker";

describe("the blank's help", () => {
  it("speaks of a dye only for an analysis that measures one", () => {
    expect(blankHelp(true, true)).toBe("The no-dye stack: its mean intensity is subtracted as background before measuring.");
    expect(blankHelp(false, false)).toBe("The no-signal (background) image. Without one, background light and detector offset count as signal.");
    expect(blankHelp(false, false)).not.toMatch(/dye/);
  });
});
