import type { AnalysisId } from "@/api/types";
import { ANALYSES, DOMAIN_PARAMS, isAnalysisId, methodsParagraph, summarySpec, tableTool } from "./analyses";
import { TEST_CATALOG } from "./testCatalog";

describe("the analysis a side run's table came from", () => {
  it("is read from the table the run recorded, so its measures keep that analysis's names", () => {
    expect(tableTool({ tool: "stats", files_read: { table: "/r/Dextran/domains_per_stack.csv" } }, TEST_CATALOG)).toBe("domains");
    expect(tableTool({ tool: "agreement", table: "/r/auc_per_stack.csv" }, TEST_CATALOG)).toBe("depth");
    expect(tableTool({ tool: "stats", files_read: { table: "/t/samples.csv" } }, TEST_CATALOG)).toBeNull();
    expect(tableTool(null, TEST_CATALOG)).toBeNull();
  });
});

describe("a run's Summary files", () => {
  it("are the catalog's, by role; none until the catalog names the per-sample and comparisons tables", () => {
    expect(summarySpec("depth", TEST_CATALOG)).toMatchObject({ perSample: "auc_per_stack.csv", profiles: "group_depth_summary.csv", groupColumn: "group" });
    expect(summarySpec("quant2d", TEST_CATALOG)).toMatchObject({ comparisons: "plots/pvalues.csv", failures: "failures.csv", labelColumn: "file" });
    expect(summarySpec("domains", undefined)).toBeNull();
    expect(summarySpec("domains", [{ ...TEST_CATALOG[0]!, outputs: { per_sample: "x.csv" } }])).toBeNull();
  });
});
import { metricInfo } from "./metrics";

const IDS: AnalysisId[] = ["domains", "depth", "viability", "quant3d", "quant2d"];

describe("the analysis registry", () => {
  it("knows every analysis the API names, and only those", () => {
    expect(Object.keys(ANALYSES).sort()).toEqual([...IDS].sort());
    expect(isAnalysisId("depth")).toBe(true);
    expect(isAnalysisId("nope")).toBe(false);
    expect(isAnalysisId("toString")).toBe(false);
  });

  it("charts and pins only columns the metric dictionary describes", () => {
    for (const id of IDS) {
      for (const column of [...ANALYSES[id].summary.metrics, ...ANALYSES[id].readout]) {
        expect(metricInfo(column, id).help, `${id}: ${column}`).not.toBe("");
      }
    }
  });

  it("sends only set settings in a preview body, nesting the domain parameters", () => {
    const body = ANALYSES.domains.previewBody!({ channel: 1, surface: "", enrich: 1.4, n_sigma: undefined, blank: "/b" });
    expect(body).toEqual({ channel: 1, params: { enrich: 1.4 } });
    expect(DOMAIN_PARAMS).toContain("split_min_distance_um");
  });

  it("writes viability's segmentation settings under seg in its manifest", () => {
    expect(ANALYSES.viability.manifest!({ live_channel: 0, dead_channel: null, method: "li", min_size: 20 })).toEqual({ live_channel: 0, seg: { method: "li", min_size: 20 } });
    expect(ANALYSES.viability.manifest!({ count_method: "all", method: "otsu", min_size: 32, threshold_scale: 1, opening: "ball" })).toEqual({
      count_method: "all",
      seg: { method: "otsu", min_size: 32, threshold_scale: 1, opening: "ball" },
    });
  });

  it("writes viability's depth settings only when they are on, the form's off as the manifest's absent null", () => {
    const off = ANALYSES.viability.manifest!({ method: "otsu", depth_profile: false, attenuation_correction: "off" });
    expect(off).toEqual({ seg: { method: "otsu" } });
    const on = ANALYSES.viability.manifest!({ method: "otsu", depth_profile: true, attenuation_correction: "first" });
    expect(on).toEqual({ seg: { method: "otsu" }, depth_profile: true, attenuation_correction: "first" });
    // the preview applies the correction too (it changes what is measured), not the per-depth tables
    expect(ANALYSES.viability.previewBody!({ method: "li", depth_profile: true, attenuation_correction: "mean" })).toEqual({ method: "li", attenuation_correction: "mean" });
    expect(ANALYSES.viability.loadSettings!({ depth_profile: true, attenuation_correction: null })).toEqual({ depth_profile: true, attenuation_correction: "off" });
    expect(ANALYSES.viability.loadSettings!({ attenuation_correction: "max" })).toEqual({ attenuation_correction: "max" });
    expect(ANALYSES.viability.manifestKeys).toEqual(expect.arrayContaining(["depth_profile", "attenuation_correction"]));
  });

  it("loads each manifest analysis's settings back as the form names them", () => {
    expect(ANALYSES.domains.loadSettings!({ channel: 1, surface: "detect", params: { enrich: 1.5, smooth_sigma_um: 5 }, figures: false, output_dir: "x" })).toEqual({ channel: 1, surface: "detect", figures: false, enrich: 1.5, smooth_sigma_um: 5 });
    expect(ANALYSES.depth.loadSettings!({ channel: 0, reducer: "median", auc_windows_um: [[0, 384]], title: "x" })).toEqual({ channel: 0, reducer: "median", auc_windows_um: [[0, 384]] });
    expect(ANALYSES.viability.loadSettings!({ dead_channel: 1, count_method: "cc", seg: { method: "li", opening: "disk", sigma: 2 } })).toEqual({
      dead_channel: 1,
      count_method: "cc",
      method: "li",
      opening: "disk",
    });
  });

  it("describes a record of an analysis it does not know in one sentence", () => {
    expect(methodsParagraph({ tool: "future", _environment: { packages: { fluorostats: "1.0" } } })).toBe("Images were analysed with fluorostats 1.0 (future).");
  });
});
