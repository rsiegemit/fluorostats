import { describe, expect, it } from "vitest";
import { axisTitle, labelWithUnit, metricInfo } from "./metrics";
import { columnLabel } from "@/features/results/columnNames";

describe("a measure's unit", () => {
  it("is written once: a window's own µm is not followed by (µm) again", () => {
    // Regression (L1): "Normalised AUC, 0–200 µm (µm)" in Trend, its axis and the column pickers
    expect(columnLabel("auc_normalized_0_200um", "depth")).not.toMatch(/µm \(µm\)/);
    // every window reads alike, the unit after the measure (r8: "0–100 µm" carried no unit, "full depth" one)
    expect(columnLabel("auc_normalized_0_200um", "depth")).toBe("Normalised AUC (µm), 0–200 µm");
    expect(columnLabel("auc_normalized_full", "depth")).toBe("Normalised AUC (µm), full depth");
    expect(labelWithUnit("Signal left at 240 µm", "%")).toBe("Signal left (%) at 240 µm");
    expect(columnLabel("total_length_um", "quant3d")).toBe("Network length (µm)");
    expect(labelWithUnit("Network length", "µm")).toBe("Network length (µm)");
    expect(labelWithUnit("Normalised AUC, 0–200 µm", "µm")).toBe("Normalised AUC (µm), 0–200 µm");
    expect(labelWithUnit("Count", null)).toBe("Count");
    expect(axisTitle(metricInfo("volume_fraction"))).toBe("Volume fraction (%)");
    expect(axisTitle({ label: "Fold", format: "fold" })).toBe("Fold (×)");
  });
  it("joins a label's own brackets rather than adding a second pair", () => {
    // Regression (r8): the figure's axis read "Viability (by area) (%)"
    expect(axisTitle({ label: "Viability (by area)", format: "percent" })).toBe("Viability (by area, %)");
    expect(labelWithUnit("Live volume fraction (3D)", "%")).toBe("Live volume fraction (3D, %)");
    expect(labelWithUnit("Depth imaged (µm)", "µm")).toBe("Depth imaged (µm)");
  });
});
