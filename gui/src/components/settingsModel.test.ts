import { describe, expect, it } from "vitest";
import type { Param } from "@/api/types";
import { limitsOf, needsMet, openOf, shownParams, splitFilter, valuesToSend } from "./settingsModel";

const param = (name: string, needs: string | null = null): Param => ({
  name,
  label: name,
  help: "",
  kind: "text",
  default: null,
  min: null,
  max: null,
  step: null,
  unit: null,
  choices: null,
  choice_labels: null,
  advanced: false,
  invert: false,
  needs,
});

describe("needsMet", () => {
  it("holds without a need, for a list holding the value, and for a value equal to it", () => {
    expect(needsMet(param("a"), {})).toBe(true);
    expect(needsMet(param("strata", "analyses=stratified"), { analyses: ["pairs", "stratified"] })).toBe(true);
    expect(needsMet(param("strata", "analyses=stratified"), { analyses: ["pairs"] })).toBe(false);
    expect(needsMet(param("threshold", "overlay=true"), { overlay: true })).toBe(true);
    expect(needsMet(param("threshold", "overlay=true"), { overlay: false })).toBe(false);
  });
});

describe("valuesToSend", () => {
  it("sends the set values of the settings shown, leaving unset ones to the command", () => {
    const params = [param("group"), param("metrics"), param("strata", "analyses=stratified"), param("analyses"), param("seed")];
    const values = { group: null, metrics: [], strata: ["day"], analyses: ["pairs"], seed: 0 };
    expect(shownParams(params, values).map((p) => p.name)).toEqual(["group", "metrics", "analyses", "seed"]);
    expect(valuesToSend(params, values)).toEqual({ analyses: ["pairs"], seed: 0 });
    expect(valuesToSend(params, { ...values, analyses: ["stratified"], group: "" })).toEqual({ strata: ["day"], analyses: ["stratified"], seed: 0 });
  });
});

describe("limitsOf", () => {
  it("takes the command's own limits, not the slider's range, and the range only when none are stated", () => {
    const slider = { min: 0, max: 30 };
    expect(limitsOf({ ...slider, lowest: 0, highest: null })).toEqual([0, null]);
    expect(limitsOf({ ...slider, lowest: null, highest: 1 })).toEqual([null, 1]);
    expect(limitsOf(slider)).toEqual([0, 30]);
  });
});

describe("splitFilter", () => {
  it("reads a row filter as its column and value, at the first =", () => {
    expect(splitFilter("role=primary")).toEqual({ column: "role", value: "primary" });
    expect(splitFilter("note=a=b")).toEqual({ column: "note", value: "a=b" });
    expect(splitFilter("role")).toEqual({ column: "role", value: "" });
  });
});

describe("openOf", () => {
  it("reads the open ends, closed when the catalog does not say", () => {
    expect(openOf({ lowest_open: true })).toEqual([true, false]);
    expect(openOf({ highest_open: true, lowest_open: false })).toEqual([false, true]);
    expect(openOf({})).toEqual([false, false]);
  });
});
