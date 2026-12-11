import { describe, expect, it } from "vitest";
import type { MetricSpec, StripGroup } from "../summaryModel";
import { boardColours, trendMetrics } from "./useBoard";

const g = (name: string, series: number) => ({ name, series }) as StripGroup;

describe("the board's colours", () => {
  const ramp = ["#000000", "#303030", "#606060", "#909090"];

  it("draws an ordered series along the ramp, the control in its grey or the colour chosen for it", () => {
    const groups = [g("0 h", 11), g("4 h", 0), g("12 h", 1), g("24 h", 2)];
    const order = groups.map((x) => x.name);
    expect(boardColours(groups, order, "0 h", null, ramp).map((x) => x.color)).toEqual([undefined, "#000000", "#484848", "#909090"]);
    expect(boardColours(groups, order, "0 h", "#cc79a7", ramp)[0]!.color).toBe("#cc79a7");
  });

  it("keeps the condition colours for names that form no series, and when the ramp is unread", () => {
    const groups = [g("Gel A", 0), g("Gel B", 1), g("Gel C", 2)];
    expect(boardColours(groups, groups.map((x) => x.name), null, null, ramp).map((x) => x.color)).toEqual([undefined, undefined, undefined]);
    const course = [g("1 day", 0), g("2 days", 1), g("3 days", 2)];
    expect(boardColours(course, course.map((x) => x.name), null, null, []).map((x) => x.color)).toEqual([undefined, undefined, undefined]);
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
});
