import { describe, expect, it } from "vitest";
import type { Param } from "@/api/types";
import { settingProblems } from "@/components";

const param = (name: string, label: string, required: boolean): Param => ({
  name,
  label,
  help: "",
  kind: "metric",
  default: null,
  min: null,
  max: null,
  step: null,
  unit: null,
  choices: null,
  choice_labels: null,
  advanced: false,
  invert: false,
  required,
});

describe("a command's required settings", () => {
  it("hold Run until Agreement has both methods, and say which is missing", () => {
    // Regression (M5): Agreement ran with no second method and failed with "Missing option '--b'"
    const params = [param("method_a", "First method", true), param("method_b", "Second method", true), param("by", "Also within each", false)];
    expect(settingProblems(params, { method_a: "area" })).toEqual(["Choose “Second method” before running."]);
    expect(settingProblems(params, { method_a: "area", method_b: "" })).toEqual(["Choose “Second method” before running."]);
    expect(settingProblems(params, { method_a: "area", method_b: "count" })).toEqual([]);
  });
});
