import type { AnalysisId } from "@/api/types";
import { ANALYSES, DOMAIN_PARAMS, isAnalysisId, methodsParagraph } from "./analyses";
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
  });

  it("flags surface detection with a median slice average, as the server would", () => {
    expect(ANALYSES.depth.problems!({ surface: "detect", reducer: "median" })).toHaveLength(1);
    expect(ANALYSES.depth.problems!({ surface: "detect", reducer: "mean" })).toEqual([]);
  });

  it("describes a record of an analysis it does not know in one sentence", () => {
    expect(methodsParagraph({ tool: "future", _environment: { packages: { fluorostats: "1.0" } } })).toBe("Images were analysed with fluorostats 1.0 (future).");
  });
});
