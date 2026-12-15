import { columnMetric, humanise, inProse, metricInfo, metricValue, shellNumber } from "./metrics";
import measureTable from "../../../src/fluorostats/measures.json";

describe("the metric dictionary", () => {
  it("gives one wording per column, wherever it is shown", () => {
    expect(metricInfo("n_components").label).toBe("Separate pieces");
    expect(metricInfo("total_length_um")).toMatchObject({ label: "Network length", unit: "µm" });
    expect(metricInfo("lambda_um").label).toBe("Penetration constant λ");
    expect(metricInfo("auc_normalized")).toMatchObject({ label: "Normalised AUC", perWindow: true });
  });

  it("names a per-window column by its measure and window, never by its raw name", () => {
    expect(metricInfo("auc_normalized_full")).toMatchObject({ label: "Normalised AUC, full depth", unit: "µm" });
    expect(metricInfo("auc_normalized_0_100um", "depth").label).toBe("Normalised AUC, 0–100 µm");
  });

  it("reads a column by what it means in the analysis that wrote it", () => {
    expect(metricInfo("volume_fraction", "domains").label).toBe("Share of material volume");
    expect(metricInfo("volume_fraction", "quant3d").label).toBe("Volume fraction");
    expect(metricInfo("n_components", "domains").label).toBe("Separate pieces");
  });

  it("humanises columns it does not know", () => {
    expect(metricInfo("porosity_pct")).toMatchObject({ label: "Porosity (%)", format: "number" });
    expect(humanise("mean_cluster_area_px")).toBe("Mean cluster area (px)");
    expect(humanise("clark_evans")).toBe("Clark evans");
    // another table's stems: acronyms and dyes kept, short forms spelt out, the unit last in brackets
    expect(["nn_dist", "gfp_coverage", "dapi_mean", "nucleus_vol_um3_median"].map(humanise)).toEqual(["NN distance", "GFP coverage", "DAPI mean", "Nucleus volume median (µm³)"]);
    expect(humanise("density_per_mm3")).toBe("Density per mm³");
    // a script's test column: the test's name as the catalog writes it, the names it joins apart, a name with its own capitals kept (r29 real-data N-3)
    expect(humanise("mwu_allBeta_vs_AlphaXY_p")).toBe("MWU all Beta vs AlphaXY p");
    expect(humanise("mwu_allXY_vs_AlphaXY_p")).toBe("MWU all XY vs AlphaXY p");
    expect(humanise("spearman_q_BH")).toBe("Spearman q BH");
    expect(humanise("meanIntensity_mRNA")).toBe("Mean Intensity mRNA");
    // a share's short form spelt out (r15 quant walk S9)
    expect(humanise("condensed_nucleus_frac")).toBe("Condensed nucleus fraction");
    expect(humanise("pct")).toBe("%");
  });

  it("uses an analysis's own word only for that analysis's runs", () => {
    expect(metricInfo("density_per_mm3", "domains").label).toBe("Structures per mm³");
    expect(metricInfo("density_per_mm3", null).label).toBe("Density per mm³");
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

  it("words the quant commands' opt-in measures and per-object columns", () => {
    // object spacing, with what Clark–Evans R means
    expect(metricInfo("clark_evans_r", "quant3d")).toMatchObject({ label: "Spacing pattern (Clark–Evans R)", digits: 2 });
    expect(metricInfo("clark_evans_r").help).toMatch(/below 1 .* cluster.* about 1 is random, above 1 .* evenly spaced/);
    expect(metricInfo("nn_mean_distance_um")).toMatchObject({ label: "Nearest-neighbour distance", unit: "µm" });
    // shape: quant2d's elongation is of objects, domains' of structures
    expect(metricInfo("median_elongation", "quant2d").label).toBe("Object elongation");
    expect(metricInfo("median_elongation", "domains").help).toContain("structure");
    // radial and angular, association, texture, intensity morphometry, ring, quant3d densities
    expect(metricInfo("radial_mean_norm_radius").label).toBe("Distance from the centre");
    expect(metricInfo("angular_resultant_length").label).toBe("Lopsidedness");
    expect(metricInfo("assoc_fraction_within_voxel")).toMatchObject({ label: "Objects on the second channel", format: "percent" });
    expect(metricInfo("mesh_size_um")).toMatchObject({ label: "Mesh size", unit: "µm" });
    expect(metricInfo("depth_p50_um").label).toBe("Depth of half the signal");
    expect(metricInfo("ring_wall_coverage_fraction").format).toBe("percent");
    expect(metricInfo("ring_lumen_present").bookkeeping).toBe(true);
    expect(metricInfo("fov_volume_mm3").bookkeeping).toBe(true);
    expect(metricInfo("length_density_um_per_mm3")).toMatchObject({ label: "Network length per mm³", unit: "µm/mm³" });
    // objects.csv: a circle's diameter in 2D, a sphere's in 3D
    expect(metricInfo("eq_diameter_um", "quant2d").help).toContain("circle");
    expect(metricInfo("eq_diameter_um", "quant3d").help).toContain("sphere");
    expect(metricInfo("elongation").label).toBe("Elongation");
  });

  it("words every ring of the position around a centre, however many the run wrote", () => {
    expect(shellNumber("radial_fraction_shell_3")).toBe(3);
    expect(shellNumber("radial_fraction_shell_x")).toBeNull();
    expect(metricInfo("radial_fraction_shell_1")).toMatchObject({ label: "Objects in ring 1", format: "percent" });
    expect(columnMetric("radial_fraction_shell_12", "quant2d").info.label).toBe("Objects in ring 12");
  });

  it("puts labels inside a sentence, keeping acronyms", () => {
    expect(inProse("Penetration constant λ")).toBe("penetration constant λ");
    expect(inProse("AUC")).toBe("AUC");
    // a label that is a place is named by its noun phrase (r14 hc R9)
    expect(inProse("In the largest piece")).toBe("share of signal in the largest piece");
    expect(inProse(metricInfo("mean_domain").label)).toBe("intensity inside structures");
    expect(inProse("3D (removes)")).toBe("3D (removes)");
  });
});

describe("a measure named mid-sentence", () => {
  it("is a noun phrase: a label that starts with a preposition gives its prose, which does not (r14 hc R9)", () => {
    const PREPOSITION = /^(in|inside|at|on|of|per|from|with|within|around|near|along|across|beyond|below|above|by|to|for|under|over|between|into|through|outside)\b/i;
    const measures = Object.values(measureTable.measures as Record<string, { label: string; prose?: string }>);
    expect(measures.filter((m) => PREPOSITION.test(m.label) && !m.prose).map((m) => m.label)).toEqual([]);
    expect(measures.filter((m) => m.prose && PREPOSITION.test(m.prose)).map((m) => m.prose)).toEqual([]);
    expect(measures.filter((m) => PREPOSITION.test(inProse(m.label))).map((m) => m.label)).toEqual([]);
  });
});
