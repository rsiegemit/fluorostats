import { describe, expect, it } from "vitest";
import type { MetricSpec, StripGroup } from "../summaryModel";
import { boardColours, trendMetrics } from "./useBoard";
import { SERIES_COUNT, pickConditionColors } from "@/lib/color";

const g = (name: string, series: number) => ({ name, series }) as StripGroup;

describe("the board's colours", () => {
  const ramp = ["#000000", "#303030", "#606060", "#909090"];
  const series = Array.from({ length: SERIES_COUNT }, (_, i) => `#${(i + 1).toString(16).padStart(2, "0")}0000`);
  const pick = (names: readonly string[], ordered: boolean, control: string | null) => pickConditionColors(names, ordered, control, series, ramp);

  it("draws an ordered series along the ramp, the control in its grey or the colour chosen for it", () => {
    const groups = [g("0 h", 11), g("4 h", 0), g("12 h", 1), g("24 h", 2)];
    const order = groups.map((x) => x.name);
    expect(boardColours(groups, order, "0 h", {}, pick).map((x) => x.color)).toEqual([undefined, "#000000", "#484848", "#909090"]);
    expect(boardColours(groups, order, "0 h", { "0 h": "#cc79a7" }, pick)[0]!.color).toBe("#cc79a7");
  });

  it("keeps the condition colours for names that form no series, and when the ramp is unread", () => {
    const groups = [g("Gel A", 0), g("Gel B", 1), g("Gel C", 2)];
    expect(boardColours(groups, groups.map((x) => x.name), null, {}, pick).map((x) => x.color)).toEqual([undefined, undefined, undefined]);
    const course = [g("1 day", 0), g("2 days", 1), g("3 days", 2)];
    expect(boardColours(course, course.map((x) => x.name), null, {}, () => []).map((x) => x.color)).toEqual([undefined, undefined, undefined]);
  });

  it("draws more than twelve unordered conditions in the one colour Experiment and the figures give them, labels telling them apart (C2, aes R1)", () => {
    const names = Array.from({ length: 13 }, (_, i) => `Gel ${String.fromCharCode(65 + i)}`);
    const groups = names.map((n, i) => g(n, i));
    const colours = boardColours(groups, names, null, {}, pick).map((x) => x.color);
    expect(colours).toEqual(pick(names, false, null));
    expect(new Set(colours).size).toBe(1);
  });
});

const m = (column: string) => ({ column }) as MetricSpec;

describe("the board's trend", () => {
  it("tests the measures the run tested, then those switched on for the run: an opt-in one is never left out", () => {
    const shown = [m("retention_240"), m("auc_0_100"), m("auc_0_200"), m("auc_absolute_0_100")];
    const tested = (c: string) => c.startsWith("auc_0");
    expect(trendMetrics(shown, tested, new Set(["retention_240"]))).toEqual(["auc_0_100", "auc_0_200", "retention_240"]);
    expect(trendMetrics(shown, tested)).toEqual(["auc_0_100", "auc_0_200"]);
    expect(trendMetrics(shown.slice(1, 3), () => false)).toEqual(["auc_0_100", "auc_0_200"]);
  });

  it("never ticks a measure tested in its own family with the main ones, so one correction never spans both (r13 walk-4 N4)", () => {
    const shown = [m("volume_fraction"), m("objects_per_mm3"), m("euler_number")];
    const apart = (c: string) => c === "objects_per_mm3";
    expect(trendMetrics(shown, () => true, new Set(), apart)).toEqual(["volume_fraction", "euler_number"]);
    // with only switched-on measures tested, those are the trend's
    expect(trendMetrics(shown.slice(1, 2), () => true, new Set(), apart)).toEqual(["objects_per_mm3"]);
  });

  it("never tests an angle for a trend, switched on or not, as the run never ranks one (r13 corr M-new1)", () => {
    const angle = { column: "object_mean_orientation_deg", circular: 180 } as MetricSpec;
    expect(trendMetrics([m("area"), angle], (c) => c === "area", new Set([angle.column]))).toEqual(["area"]);
    expect(trendMetrics([m("area"), angle], () => false)).toEqual(["area"]);
  });
});
