import { describe, expect, it } from "vitest";
import { axisTitle, labelWithUnit, metricInfo } from "./metrics";
import { columnLabel } from "@/features/results/columnNames";

describe("a measure's unit", () => {
  it("is written once: a window's own µm is not followed by (µm) again", () => {
    // Regression (L1): "Normalised AUC, 0–200 µm (µm)" in Trend, its axis and the column pickers
    expect(columnLabel("auc_normalized_0_200um", "depth")).not.toMatch(/\(µm\)/);
    expect(columnLabel("total_length_um", "quant3d")).toBe("Network length (µm)");
    expect(labelWithUnit("Network length", "µm")).toBe("Network length (µm)");
    expect(labelWithUnit("Normalised AUC, 0–200 µm", "µm")).toBe("Normalised AUC, 0–200 µm");
    expect(labelWithUnit("Count", null)).toBe("Count");
    expect(axisTitle(metricInfo("volume_fraction"))).toBe("Volume fraction (%)");
    expect(axisTitle({ label: "Fold", format: "fold" })).toBe("Fold (×)");
  });
});
