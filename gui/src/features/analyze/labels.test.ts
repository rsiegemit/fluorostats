import type { DepthOut, PreviewOut, Scalar } from "@/api/types";
import { depthChartModel, depthPoints, nearestIndex, surfaceReference } from "./depthGeometry";
import { channelUsed } from "@/lib/channelName";
import { metricInfo, setPixelUnits } from "@/lib/metrics";
import { aucRows, besideReadout, diffuseCaution, domainStats, lambdaText, liveReadout, measuredRows, positionCaveat, quant3dView, sliceOf, sortStructures, structurePoints, surfaceRows, toStructures, uniqueWarnings } from "./labels";

const found = (summary: Record<string, Scalar>) => ({ summary }) as PreviewOut;

// The shape of a real /preview/domains summary (synthetic droplets).
const domainsSummary = {
  usable_depth_um: 110.4,
  n_domains: 3,
  n_domains_untruncated: 2,
  n_domains_large: 2,
  volume_fraction: 0.0307,
  median_eq_diameter_um: 57.96,
  median_sphericity: 0.9266,
  median_enrichment: 2.4613,
  domain_matrix_ratio: 2.464,
  nn_distance_um: 134.54,
  large_diameter_um: 50,
};

describe("domainStats", () => {
  it("labels and formats every summary number the brief asks for", () => {
    const rows = domainStats(domainsSummary);
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(rows.map((r) => r.label)).toEqual([
      "Structures found",
      "Structures ≥ 50 µm",
      "Share of material volume",
      "Typical diameter",
      "Roundness",
      "Brightness inside vs outside",
      "Usable depth",
      "Nearest-neighbour spacing",
    ]);
    expect(byKey.n_domains!.value).toBe("3");
    expect(byKey.n_domains!.hint).toMatch(/^2 lie fully inside/);
    expect(byKey.volume_fraction).toMatchObject({ value: "3.1", unit: "%" });
    expect(byKey.median_eq_diameter_um).toMatchObject({ value: "58.0", unit: "µm" });
    expect(byKey.median_sphericity!.value).toBe("0.93");
    expect(byKey.median_enrichment).toMatchObject({ value: "2.46", unit: "×" });
  });

  it("shows missing values as an em dash", () => {
    const rows = domainStats({ n_domains: 0, nn_distance_um: null });
    expect(rows.find((r) => r.key === "nn_distance_um")!.value).toBe("—");
    expect(rows.find((r) => r.key === "n_domains_large")!.label).toBe("Large structures");
    expect(rows.find((r) => r.key === "median_enrichment")!.value).toBe("—");
  });

  it("says why sizes and shapes are not measured when every structure touches an edge (a narrow field)", () => {
    const rows = domainStats({ n_domains: 2, n_domains_untruncated: 0, median_eq_diameter_um: null, median_sphericity: null, volume_fraction: 0.04 });
    const reason = "Every structure touches an edge.";
    expect(rows.find((r) => r.key === "median_eq_diameter_um")).toMatchObject({ value: "—", reason });
    expect(rows.find((r) => r.key === "median_sphericity")).toMatchObject({ value: "—", reason });
    expect(rows.find((r) => r.key === "volume_fraction")!.reason).toBeUndefined();
    // none found: nothing to say beyond the count
    expect(domainStats({ n_domains: 0, n_domains_untruncated: 0, median_eq_diameter_um: null }).find((r) => r.key === "median_eq_diameter_um")!.reason).toBeUndefined();
  });
});

describe("structures", () => {
  const table = [
    { label: 1, eq_diameter_um: 40, depth_um: 30, z_um: 50.2, enrichment: 2, sphericity: 0.9, truncated: false },
    { label: 2, eq_diameter_um: 80, depth_um: null, z_um: 12, enrichment: 1.5, sphericity: 0.8, truncated: true },
    { label: 3, eq_diameter_um: 60, depth_um: 10, z_um: 1000, enrichment: null, sphericity: 0.95, truncated: false },
  ];
  const rows = toStructures(table);

  it("types the server's rows", () => {
    expect(rows[1]).toEqual({ label: 2, diameter: 80, depth: null, zUm: 12, enrichment: 1.5, sphericity: 0.8, truncated: true });
  });

  it("sorts either way with missing values last", () => {
    expect(sortStructures(rows, "diameter", true).map((r) => r.label)).toEqual([2, 3, 1]);
    expect(sortStructures(rows, "depth", false).map((r) => r.label)).toEqual([3, 1, 2]);
    expect(sortStructures(rows, "enrichment", true).map((r) => r.label)).toEqual([1, 2, 3]);
    expect(rows.map((r) => r.label)).toEqual([1, 2, 3]);
  });

  it("finds the slice of a structure's centre, clamped to the stack", () => {
    expect(sliceOf(50.2, 4.8, 24)).toBe(10);
    expect(sliceOf(1000, 4.8, 24)).toBe(23);
    expect(sliceOf(null, 4.8, 24)).toBeNull();
    expect(sliceOf(10, 0, 24)).toBeNull();
  });
});

describe("measuredRows", () => {
  it("shows an area once, though the summary holds it in pixels and in µm² (r14 walk-4 G2)", () => {
    const summary = { mean_cluster_area_px: 164, mean_cluster_area_um2: 164, area_fraction: 0.2 };
    expect(measuredRows(summary, "quant2d").map((r) => r.key)).toEqual(["mean_cluster_area_um2", "area_fraction"]);
    setPixelUnits(true);
    try {
      expect(measuredRows(summary, "quant2d").map((r) => r.key)).toEqual(["mean_cluster_area_px", "area_fraction"]);
    } finally {
      setPixelUnits(false);
    }
  });

  it("flags bright-peak counts and viability where peaks far outnumber the cells found as blobs, or the signal is near the noise", () => {
    const crowdedDead = { n_live_cc: 77, n_dead_cc: 106, n_live_maxima: 78, n_dead_maxima: 2116, viability_maxima: 0.036, viability_cc: 0.42, regime_snr: 14.3 };
    const rows = Object.fromEntries(measuredRows(crowdedDead, "viability").map((r) => [r.key, r]));
    expect(rows.n_dead_maxima!.caution).toBe("Unreliable here: 20× more peaks than dead cells found as blobs, so noise is likely counted.");
    expect(rows.viability_maxima!.caution).toBe(rows.n_dead_maxima!.caution);
    expect(rows.n_live_maxima!.caution).toBeUndefined();
    expect(rows.n_dead_cc!.caution).toBeUndefined();
    const noisy = Object.fromEntries(measuredRows({ n_live_cc: 434, n_live_maxima: 500, viability_maxima: 0.4, regime_snr: 2.21 }, "viability").map((r) => [r.key, r]));
    expect(noisy.n_live_maxima!.caution).toBe("Unreliable here: the signal stands only 2.2 above the noise.");
    expect(noisy.viability_maxima!.caution).toBe(noisy.n_live_maxima!.caution);
    // the rule follows the columns, not the analysis's name: a summary with no peak counts never carries it
    expect(measuredRows({ area_fraction: 0.2, regime_snr: 1.2 }, "quant2d").every((r) => !r.caution)).toBe(true);
  });

  it("lists the numbers the dictionary names, in the run's order, leaving out text and unknown columns", () => {
    const rows = measuredRows({ live_cov_frac: 0.4, live_channel_name: "Calcein", made_up_column: 3, viability_area: 0.9 }, "viability");
    expect(rows.map((r) => [r.key, r.label, r.value, r.unit])).toEqual([
      ["live_cov_frac", "Live coverage", "40.0", "%"],
      ["viability_area", "Viability (by area)", "90.0", "%"],
    ]);
  });
});

describe("quant3dView", () => {
  const base = {
    shape: "(1, 24, 96, 96)",
    voxel_size_um: "(4.8, 2.5, 2.5)",
    voxel_size_source: "z:file",
    channel_used: "0 (Ch1)",
    volume_fraction: 0.0359,
    n_components: 2,
    euler_number: 2,
    largest_component_fraction: 0.505,
    coverage_tile_cv: 2.818,
    coverage_morans_i: -0.0509,
  };
  const unmeasured = { total_length_um: null, n_branches: null, n_junctions: null, n_junction_nodes: null, mean_branch_length_um: null };

  it("labels known metrics and leaves out the skeleton when it was not measured", () => {
    const v = quant3dView({ ...base, ...unmeasured });
    expect(v.rows.map((r) => r.label)).toEqual(["Volume fraction", "Separate pieces", "In the largest piece", "Euler number", "Coverage unevenness (CV)", "Coverage clustering"]);
    expect(v.rows[0]).toMatchObject({ value: "3.6", unit: "%" });
    expect(v.skeleton).toEqual([]);
    expect(v.other).toEqual([]);
    // a reader's "Ch1" only numbers the channel: named by its place, as the menus name it (cycle lib #6)
    expect(v.channel).toBe("Channel 1");
  });

  it("names the channel measured as the menus do: its name, else Channel N counted from 1", () => {
    expect(channelUsed("0 (Alexa Fluor 488)")).toBe("Alexa Fluor 488");
    expect(channelUsed("1 ()")).toBe("Channel 2");
    expect(channelUsed("2")).toBe("Channel 3");
    expect(channelUsed("FITC")).toBe("FITC");
    expect(channelUsed(null)).toBeNull();
    expect(channelUsed("")).toBeNull();
  });

  it("shows skeleton metrics when measured and unknown keys under other", () => {
    const v = quant3dView({ ...base, total_length_um: 1234.5, n_branches: 12, n_junctions: 3, n_junction_nodes: 5, mean_branch_length_um: 20.1, porosity_pct: 4 });
    expect(v.skeleton.map((r) => r.label)).toEqual(["Network length", "Branches", "Junctions", "Junction-to-junction branches", "Mean branch length"]);
    expect(v.other).toEqual([{ key: "porosity_pct", label: "Porosity (%)", value: "4" }]);
  });
});

const depthOut: DepthOut = {
  seconds: 1.2,
  profile: {
    depth_um: [0, 10, 20, 30],
    raw_mean: [110, 70, 46, null],
    bg_subtracted: [100, 60, 36, null],
    normalized: [1, 0.6, 0.36, null],
  },
  auc: {
    full: { absolute: 1000, normalized: 18.4, covered_um: 30, width_um: 30 },
    "0_100um": { absolute: 1000, normalized: 18.4, covered_um: 30, width_um: 100 },
  },
  fit: { lambda_um: 19.58, I0: 100, r_squared: 0.99, fit_ok: true },
  surface: { surface_mode: "detect", surface_offset_um: 12.5, surface_censored_fraction: 0.25 },
  r2_threshold: 0.8,
  windows: [
    { label: "0_100um", title: "0–100 µm" },
    { label: "full", title: "full depth" },
  ],
  warnings: [],
};

describe("depth labels", () => {
  it("lists AUC windows by the server's titles, full depth last, with a coverage caveat", () => {
    const rows = aucRows({ ...depthOut, windows: [...depthOut.windows].reverse() });
    expect(rows.map((r) => r.label)).toEqual(["0–100 µm", "Full depth"]);
    expect(rows[0]!.caveat).toMatch(/covers only 30 of these 100 µm/);
    expect(rows[1]!.caveat).toBeUndefined();
  });

  it("shows an AUC at the digits of the readout over it, one precision for one number (r31 real-data E5)", () => {
    const out = { ...depthOut, auc: { ...depthOut.auc, "0_100um": { absolute: 1, normalized: 89.98, covered_um: 100, width_um: 100 }, full: { absolute: 1, normalized: 294.958, covered_um: 30, width_um: 30 } } };
    const rows = aucRows(out);
    expect(rows.map((r) => r.value)).toEqual(["90.0", "295"]);
    expect(rows[0]!.value).toBe(liveReadout("depth", out).find((r) => r.key === "auc_normalized")!.value);
  });

  it("explains λ or why it is missing", () => {
    expect(lambdaText(depthOut.fit, 0.8).value).toBe("19.6");
    // at the precision of the readout over it: "179", never "179.1" under "179 µm" (r15 walk-6 L5)
    const long = { ...depthOut.fit, lambda_um: 179.1 };
    expect(lambdaText(long, 0.8).value).toBe(liveReadout("depth", { ...depthOut, fit: long }).find((r) => r.key === "lambda_um")!.value);
    const beyond = lambdaText({ lambda_um: null, I0: null, r_squared: 1, fit_ok: false, censored: "above", bound_um: 475 }, 0.8);
    expect(beyond).toEqual({ value: null, explanation: expect.stringMatching(/^λ lies beyond the depths sampled \(> 475 µm, right-censored\)/) });
    expect(beyond.explanation).not.toMatch(/single exponential/);
    expect(lambdaText({ lambda_um: null, I0: null, r_squared: 1, fit_ok: false, censored: "above", bound_um: null }, 0.8).explanation).toContain("> the stack's depth");
    expect(lambdaText({ lambda_um: null, I0: null, r_squared: 1, fit_ok: false, censored: "below", bound_um: 2 }, 0.8).explanation).toMatch(/^λ is shorter than a z-step \(< 2 µm\)/);
    expect(lambdaText({ lambda_um: null, I0: null, r_squared: 1, fit_ok: false, censored: "below", bound_um: null }, 0.8).explanation).toContain("(< a z-step)");
    const poor = lambdaText({ lambda_um: 40, I0: 1, r_squared: 0.42, fit_ok: false }, 0.8);
    expect(poor.value).toBeNull();
    expect(poor.explanation).toMatch(/R² = 0.42; at least 0.8 is needed/);
    // a fit of no use reads "0.00" here as in the engine's own sentence, never "0" or "-0.00" (r37 walk F-2)
    expect(lambdaText({ lambda_um: 40, I0: 1, r_squared: 0, fit_ok: false }, 0.85).explanation).toMatch(/R² = 0\.00; at least 0\.85 is needed/);
    expect(lambdaText({ lambda_um: 40, I0: 1, r_squared: -5.4e-8, fit_ok: false }, 0.85).explanation).toMatch(/R² = 0\.00;/);
    expect(lambdaText({ lambda_um: null, I0: null, r_squared: null, fit_ok: false }, 0.8).explanation).toMatch(/does not fall with depth/);
  });

  it("states surface facts only when the surface was detected", () => {
    expect(surfaceRows(depthOut.surface)!.map((r) => r.value)).toEqual(["12.5", "25"]);
    // never "already inside the sample 100 %" beside the slice it lies in left out as partly outside (r15 walk-6 L4)
    const share = surfaceRows(depthOut.surface)![1]!;
    expect(`${share.label} ${share.hint}`).not.toMatch(/inside the sample/);
    expect(share.label).toBe(metricInfo("surface_censored_fraction", "depth").label);
    expect(surfaceRows({ surface_mode: "first_slice", surface_offset_um: null, surface_censored_fraction: null })).toBeNull();
  });

  it("merges warnings once each", () => {
    expect(uniqueWarnings(["a", "b"], undefined, ["b", "c"])).toEqual(["a", "b", "c"]);
  });
  it("says a blank's dark slices as a sentence, never a log line", () => {
    expect(uniqueWarnings(["blank no dye 2.oib: left out 1 of its 55 slices whose mean is zero or below (0 mid-stack, 1 at the end)."])).toEqual([
      "1 of the 55 slices of the blank no dye 2.oib averages zero or below (1 at its end), so it is left out of the background subtracted.",
    ]);
    expect(uniqueWarnings(["blank a.tif, b.tif: left out 3 of its 40 slices whose mean is zero or below (2 mid-stack, 1 at the end)."])).toEqual([
      "3 of the 40 slices of the blank a.tif, b.tif average zero or below (2 mid-stack, 1 at its end), so they are left out of the background subtracted.",
    ]);
  });
});

describe("depth chart geometry", () => {
  it("recovers the surface reference and puts the fit on the normalised axis", () => {
    expect(surfaceReference(depthOut.profile)).toBeCloseTo(100);
    const pts = depthPoints(depthOut);
    expect(pts[0]!.fit).toBeCloseTo(1);
    expect(pts[2]!.fit).toBeCloseTo(Math.exp(-20 / 19.58));
    expect(pts[3]!.measured).toBeNull();
  });

  it("draws no fit when the fit failed", () => {
    const pts = depthPoints({ ...depthOut, fit: { ...depthOut.fit, fit_ok: false } });
    expect(pts.every((p) => p.fit === null)).toBe(true);
    expect(depthChartModel(pts, { width: 300, height: 200, margin: { top: 0, right: 0, bottom: 0, left: 0 } }).fitPath).toBeNull();
  });

  it("scales depth across the width and intensity up the height, from 0 to at least 1.1", () => {
    const m = depthChartModel(depthPoints(depthOut), { width: 330, height: 210, margin: { top: 10, right: 0, bottom: 0, left: 30 } });
    expect(m.x(0)).toBe(30);
    expect(m.x(30)).toBe(330);
    expect(m.y.domain()[0]).toBe(0);
    expect(m.y.domain()[1]).toBeGreaterThanOrEqual(1.1);
    expect(m.measuredPath.startsWith("M30,")).toBe(true);
    expect(nearestIndex(m.points, m.x, 140)).toBe(1);
    expect(nearestIndex([], m.x, 140)).toBe(-1);
  });
});

describe("liveReadout", () => {
  it("pins the four structure numbers for domains", () => {
    const rows = liveReadout("domains", found(domainsSummary));
    expect(rows.map((r) => [r.label, r.value, r.unit])).toEqual([
      ["Structures found", "3", undefined],
      ["Share of material volume", "3.1", "%"],
      ["Typical diameter", "58.0", "µm"],
      ["Brightness inside vs outside", "2.46", "×"],
    ]);
  });

  it("says under the typical diameter why it is not measured when every structure touches an edge", () => {
    const rows = liveReadout("domains", found({ n_domains: 2, n_domains_untruncated: 0, median_eq_diameter_um: null, volume_fraction: 0.04 }));
    expect(rows.find((r) => r.key === "median_eq_diameter_um")!.reason).toBe("Every structure touches an edge.");
  });

  it("gives every number the stack has none for the analysis's own reason, as a sentence", () => {
    const rows = liveReadout("domains", found({ n_domains: 0, volume_fraction: null, median_eq_diameter_um: null, enrichment: null, reason: "usable depth is 0 µm" }));
    expect(rows.filter((r) => r.value === "—").map((r) => r.reason)).toEqual(["Usable depth is 0 µm.", "Usable depth is 0 µm.", "Usable depth is 0 µm."]);
    expect(rows.find((r) => r.key === "n_domains")!.reason).toBeUndefined();
  });

  it("keeps the same rows with dashes before the first result", () => {
    expect(liveReadout("domains", null).map((r) => r.value)).toEqual(["—", "—", "—", "—"]);
    expect(liveReadout("quant3d", null).map((r) => r.label)).toEqual(["Volume fraction", "Separate pieces"]);
  });

  it("says why λ is not measured, in the server's words (cells U2)", () => {
    const reason = "the fit's R² 0.42 is below the 0.85 required: the profile does not fall as one exponential (compare the AUC instead)";
    const poor = { ...depthOut, fit: { lambda_um: null, I0: null, r_squared: 0.42, fit_ok: false, censored: "", reason } };
    const lambda = liveReadout("depth", poor).find((r) => r.key === "lambda_um")!;
    expect(lambda.value).toBe("—");
    expect(lambda.reason).toBe("The fit's R² 0.42 is below the 0.85 required: the profile does not fall as one exponential (compare the AUC instead).");
    expect(liveReadout("depth", depthOut).find((r) => r.key === "lambda_um")!.reason).toBeUndefined();
  });

  it("shows volume fraction and pieces for quant3d", () => {
    expect(liveReadout("quant3d", found({ volume_fraction: 0.125, n_components: 14 })).map((r) => r.value)).toEqual(["12.5", "14"]);
  });

  it("shows λ and the first window's area for depth, λ dashed without a fit", () => {
    expect(liveReadout("depth", depthOut).map((r) => [r.label, r.value])).toEqual([
      ["Penetration constant λ", "19.6"],
      ["Normalised AUC, 0–100 µm", "18.4"],
    ]);
    expect(liveReadout("depth", null).map((r) => [r.label, r.value])).toEqual([
      ["Penetration constant λ", "—"],
      ["Normalised AUC", "—"],
    ]);
    expect(liveReadout("depth", { ...depthOut, fit: { ...depthOut.fit, fit_ok: false } })[0]!.value).toBe("—");
    // beyond the depths sampled: its bound, right-censored, never "Not measured"
    const beyond = { ...depthOut, fit: { ...depthOut.fit, lambda_um: null, fit_ok: false, censored: "above" as const, bound_um: 475.2 } };
    // one precision for the bound wherever it is said, as the run's tables write it: 3 figures, 475.2 reads 475 (r29 real-data E2)
    expect(liveReadout("depth", beyond)[0]).toMatchObject({ value: "> 475", unit: "µm" });
    expect(lambdaText(beyond.fit, 0.8).explanation).toMatch(/^λ lies beyond the depths sampled \(> 475 µm, right-censored\)/);
    expect(liveReadout("depth", { ...beyond, fit: { ...beyond.fit, bound_um: null } })[0]).toMatchObject({ value: "> stack depth" });
  });

  it("measures nothing on a stack of one value, and says so on every row (ood P11)", () => {
    const rows = liveReadout("depth", { ...depthOut, constant: 1000 });
    expect(rows.map((r) => r.value)).toEqual(["—", "—"]);
    expect(rows.every((r) => r.reason === "Every voxel holds 1,000, so there is no signal to measure.")).toBe(true);
    expect(liveReadout("depth", { ...depthOut, constant: null })[0]!.value).toBe("19.6");
  });

  it("names the window in pixels on a stack that records no pixel size (ood P58)", () => {
    setPixelUnits(true);
    try {
      expect(liveReadout("depth", depthOut)[1]!.label).toBe("Normalised AUC, 0–100 px");
    } finally {
      setPixelUnits(false);
    }
  });

  it("gives a dashed λ the server's reason even when the fit itself passed", () => {
    const reason = "the stack ends before the signal falls to 37 %";
    const lambda = liveReadout("depth", { ...depthOut, fit: { ...depthOut.fit, lambda_um: null, reason } })[0]!;
    expect(lambda).toMatchObject({ value: "—", reason: "The stack ends before the signal falls to 37 %." });
  });
});

describe("the Results list under the readout", () => {
  it("leaves out the numbers the readout already pins", () => {
    const keys = besideReadout("domains", domainStats(domainsSummary)).map((r) => r.key);
    expect(keys).not.toContain("n_domains");
    expect(keys).not.toContain("volume_fraction");
    expect(keys).not.toContain("median_eq_diameter_um");
    expect(keys).not.toContain("median_enrichment");
    expect(keys).toContain("median_sphericity");
    expect(keys).toContain("n_domains_large");
  });
});

describe("structurePoints", () => {
  it("places each structure by its diameter and depth, leaving out one missing either", () => {
    const rows = toStructures([
      { label: 1, eq_diameter_um: 30, depth_um: 12 },
      { label: 2, eq_diameter_um: 55.5, depth_um: 40 },
      { label: 3, eq_diameter_um: null, depth_um: 9 },
    ]);
    expect(structurePoints(rows)).toEqual([
      { name: "Structures", series: 0, points: [
        { x: 30, y: 12, label: "Structure 1" },
        { x: 55.5, y: 40, label: "Structure 2" },
      ] },
    ]);
  });
});

describe("a 3D preview of diffuse signal", () => {
  it("cautions when most of the stack is signal in thousands of pieces, and only then", () => {
    expect(diffuseCaution({ volume_fraction: 0.4, n_components: 62000 })).toBe("This looks like diffuse signal, not a network: most of the stack is signal, in thousands of pieces. If a dye fills the sample, try Dye penetration with depth.");
    expect(diffuseCaution({ volume_fraction: 0.4, n_components: 12 })).toBeNull();
    expect(diffuseCaution({ volume_fraction: 0.03, n_components: 62000 })).toBeNull();
    expect(diffuseCaution({})).toBeNull();
  });
});

describe("numbers from channels taken by position", () => {
  it("are marked beside the readout, naming which channel was guessed", () => {
    const w = (role: string, i: number) => `no channel name identifies the ${role} channel among ['Ch1', 'Ch2']; using channel ${i} by position`;
    expect(positionCaveat([w("live", 0)])).toBe("These numbers assume the live channel was taken by position: no channel name said which. Check them under Settings.");
    expect(positionCaveat([w("live", 0), w("dead", 1)])).toContain("live and dead channels were taken");
    expect(positionCaveat(["other"])).toBeNull();
    expect(positionCaveat(undefined)).toBeNull();
  });
});
