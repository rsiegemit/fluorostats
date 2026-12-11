import { describe, expect, it } from "vitest";
import type { GroupSummary } from "./chartModel";
import { summaryRows } from "./GroupSummarySection";
import type { MetricSpec } from "./summaryModel";

const summary = (mean: number, spread: number): GroupSummary => ({ metric: "m", spread: "SD", points: [{ group: "A", series: 0, mean, spread, median: null, n: 3 }] }) as GroupSummary;
const metric = (format: MetricSpec["format"]): MetricSpec => ({ column: "m", label: "Measure", unit: "", format, help: "" }) as MetricSpec;

describe("condition means ± spread (r10 extrusion N7)", () => {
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
