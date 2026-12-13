import { describe, expect, it } from "vitest";
import { railTitle } from "./RunsRail";

describe("a run's name in the rail (aes A11, walk-4 L9, paper 13)", () => {
  it("keeps the part that tells runs of one name apart, cut in the middle", () => {
    const original = "Sample A Live Dead viability";
    const repeat = `${original} · Sensitivity 1.3`;
    expect(railTitle(original)).toBe(original);
    const cut = railTitle(repeat);
    expect(cut.length).toBeLessThanOrEqual(30);
    expect(cut).toMatch(/…/);
    expect(cut.endsWith("· Sensitivity 1.3")).toBe(true);
    expect(railTitle("Absolute AUC (a.u. × µm) of every stack, 0–10 µm").endsWith("0–10 µm")).toBe(true);
  });

  it("cuts a name with no such end in its middle", () => {
    const long = "A very long experiment name written in full by its author";
    expect(railTitle(long).length).toBeLessThanOrEqual(30);
    expect(railTitle(long)).toMatch(/^A very long.*…/);
  });
});
