import { describe, expect, it } from "vitest";
import { railTitle } from "./RunsRail";

describe("a run's name in the rail (aes A11, walk-3 L9, paper 13; r13 aes X2)", () => {
  it("keeps the part that tells runs of one name apart whole, the rest left to the column's one end ellipsis", () => {
    const original = "Sample A Live Dead viability";
    expect(railTitle(original)).toEqual({ head: original, tail: "" });
    expect(railTitle(`${original} · Sensitivity 1.3`)).toEqual({ head: original, tail: " · Sensitivity 1.3" });
    expect(railTitle("Absolute AUC (a.u. × µm) of every stack, 0–10 µm").tail).toBe(", 0–10 µm");
  });

  it("never cuts a name itself: no middle ellipsis, and an end too long to keep whole is not split off", () => {
    const long = "A very long experiment name written in full by its author";
    expect(railTitle(long)).toEqual({ head: long, tail: "" });
    expect(railTitle(`${long} · a second part that is long as well`).tail).toBe("");
    // a setting named at length keeps its value whole, the text after the setting's own name, of any length (r15 Live/Dead L9)
    expect(railTitle("Copy run · Signal threshold Li (fainter structures)", "Signal threshold")).toEqual({ head: "Copy run · Signal threshold", tail: " Li (fainter structures)" });
    expect(railTitle("Copy run · Signal threshold Li (fainter structures)")).toEqual({ head: "Copy run · Signal threshold Li (fainter structures)", tail: "" });
    expect(Object.values(railTitle(`${long} · Sensitivity 1.3`)).join("")).not.toMatch(/…/);
  });
});
