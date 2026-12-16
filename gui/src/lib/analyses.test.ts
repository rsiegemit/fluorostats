import type { AnalysisId } from "@/api/types";
import { ANALYSES, isAnalysisId, methodsParagraph, summarySpec, tableTool } from "./analyses";
import { TEST_CATALOG } from "@/test/catalog";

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

  it("describes a record of an analysis it does not know in one sentence", () => {
    expect(methodsParagraph({ tool: "future", _environment: { packages: { fluorostats: "1.0" } } })).toBe("Images were analysed with fluorostats 1.0 (future).");
  });
});
