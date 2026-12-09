import { columnMetric, humanise, inProse, metricInfo, metricValue } from "./metrics";

describe("the metric dictionary", () => {
  it("gives one wording per column, wherever it is shown", () => {
    expect(metricInfo("n_components").label).toBe("Separate pieces");
    expect(metricInfo("total_length_um")).toMatchObject({ label: "Network length", unit: "µm" });
    expect(metricInfo("lambda_um").label).toBe("Penetration constant λ");
    expect(metricInfo("auc_normalized")).toMatchObject({ label: "Normalised AUC", perWindow: true });
  });

  it("reads a column by what it means in the analysis that wrote it", () => {
    expect(metricInfo("volume_fraction", "domains").label).toBe("Share of gel volume");
    expect(metricInfo("volume_fraction", "quant3d").label).toBe("Volume fraction");
    expect(metricInfo("n_components", "domains").label).toBe("Separate pieces");
  });

  it("humanises columns it does not know", () => {
    expect(metricInfo("porosity_pct")).toMatchObject({ label: "Porosity (%)", format: "number" });
    expect(humanise("mean_cluster_area_px")).toBe("Mean cluster area (px)");
    expect(humanise("clark_evans")).toBe("Clark evans");
  });

  it("formats values in the column's format", () => {
    expect(metricValue(metricInfo("volume_fraction"), 0.0359)).toEqual({ value: "3.6", unit: "%" });
    expect(metricValue(metricInfo("median_enrichment"), 2.4613)).toEqual({ value: "2.46×", unit: undefined });
    expect(metricValue(metricInfo("n_components"), 14)).toEqual({ value: "14", unit: undefined });
    expect(metricValue(metricInfo("median_eq_diameter_um"), null)).toEqual({ value: "—", unit: "µm" });
  });

  it("reads a per-window column as its metric and window", () => {
    expect(columnMetric("auc_absolute_0_100um", "depth")).toMatchObject({ info: { label: "Absolute AUC" }, window: "0_100um" });
    expect(columnMetric("window_covered_um_full")).toMatchObject({ info: { label: "Depth covered" }, window: "full" });
    expect(columnMetric("lambda_um", "depth")).toMatchObject({ info: { label: "Penetration constant λ" }, window: null });
    expect(columnMetric("odd_column")).toMatchObject({ info: { label: "Odd column" }, window: null });
  });

  it("marks run records that are not measurements", () => {
    expect(metricInfo("px_um").bookkeeping).toBe(true);
    expect(columnMetric("window_complete_0_100um").info.bookkeeping).toBe(true);
    expect(metricInfo("viability_area").bookkeeping).toBeUndefined();
  });

  it("puts labels inside a sentence, keeping acronyms", () => {
    expect(inProse("Penetration constant λ")).toBe("penetration constant λ");
    expect(inProse("AUC")).toBe("AUC");
    expect(inProse("3D (removes)")).toBe("3D (removes)");
  });
});
