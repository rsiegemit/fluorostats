import { describe, expect, it } from "vitest";
import type { GroupSummary } from "./chartModel";
import type { StripGroup } from "./summaryModel";
import { boardColour, summaryRows } from "./GroupSummarySection";
import { boardColours } from "./board/useBoard";
import { SERIES_COUNT, pickConditionColors } from "@/lib/color";
import type { MetricSpec } from "./summaryModel";

const summary = (mean: number, spread: number): GroupSummary => ({ metric: "m", spread: "SD", points: [{ group: "A", series: 0, mean, spread, median: null, n: 3 }] }) as GroupSummary;
const metric = (format: MetricSpec["format"]): MetricSpec => ({ column: "m", label: "Measure", unit: "", format, help: "" }) as MetricSpec;

describe("condition means ± spread (r10 injection N7)", () => {
  it("never draws a share below 0: the interval stops there with a cap", () => {
    const [row] = summaryRows(summary(0.0508, 0.135), metric("percent"));
    expect(row).toMatchObject({ low: 0, lowClipped: true });
    expect(row!.high).toBeCloseTo(0.1858);
  });

  it("keeps a measure that may be negative, and a share whose spread stays above 0, as it is", () => {
    expect(summaryRows(summary(1, 3), metric("number"))[0]).toMatchObject({ low: -2, lowClipped: false });
    expect(summaryRows(summary(0.5, 0.1), metric("percent"))[0]!.low).toBeCloseTo(0.4);
  });
});

describe("condition means as the board draws them", () => {
  const ramp = ["#000000", "#303030", "#606060", "#909090"];
  const series = Array.from({ length: SERIES_COUNT }, (_, i) => `#${(i + 1).toString(16).padStart(2, "0")}0000`);
  const pick = (names: readonly string[], ordered: boolean, control: string | null) => pickConditionColors(names, ordered, control, series, ramp);
  const order = ["30 min", "2 h", "1 d"];
  const means = (ns: (number | null)[], values = [0.0678, 0.0243, 0.103]): GroupSummary =>
    ({ metric: "m", spread: "SD", points: order.map((group, i) => ({ group, series: i, mean: values[i]!, spread: 0.0105, median: null, n: ns[i]! })) }) as GroupSummary;

  it("colours an ordered series' means as the board colours its dots (r13 aes X1)", () => {
    const board = boardColours(order.map((name, i) => ({ name, series: i }) as StripGroup), order, null, null, pick).map((x) => x.color);
    const rows = summaryRows(means([3, 3, 3]), metric("percent"), boardColour(order, null, null, pick));
    expect(rows.map((r) => r.color)).toEqual(board);
    expect(new Set(board).size).toBe(3);
  });

  it("writes every mean at the dots panels' one precision, and the sample count once when all agree (r13 aes N11, N12)", () => {
    const rows = summaryRows(means([3, 3, 3]), metric("percent"));
    // an SD of 1.05 points over 3 samples is an SEM of 0.61: every mean and spread to its two decimals (r14 walk-3 R14-6)
    expect(rows.map((r) => r.note)).toEqual(["6.78 % ± 1.05", "2.43 % ± 1.05", "10.30 % ± 1.05"]);
    // an SEM of 1.05 points: one decimal
    expect(summaryRows({ ...means([30, 30, 30]), spread: "SEM" }, metric("percent")).map((r) => r.note)).toEqual(["6.8\u00a0% ± 1.1", "2.4\u00a0% ± 1.1", "10.3\u00a0% ± 1.1"]);
    expect(summaryRows(means([3, 2, 3]), metric("percent"))[1]!.note).toMatch(/, 2 samples$/);
  });
});
