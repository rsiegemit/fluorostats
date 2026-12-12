import { describe, expect, it } from "vitest";
import type { Analysis } from "@/api/types";
import { methodsParagraph } from "./analyses";

const analysis = {
  id: "quant2d",
  input: "folder",
  tested_metrics: [],
  params: [],
  optional_metrics: {
    object_homogeneity: ["object_centroid_gini", "object_centroid_cv"],
    point_pattern: ["morisita_index", "quadrat_vmr", "lacunarity", "ripley_l_minus_r_um", "clark_evans_field"],
  },
} as unknown as Analysis;
const run = (extra: Record<string, unknown>) => ({ tool: "quant2d", status: "complete", input_dir: "/d", files_read: { files: ["/d/A/1.tif", "/d/B/2.tif"] }, ...extra });

describe("Methods on the comparison of the spatial statistics (r12 paper L19)", () => {
  it("says what the statistics were compared by, and that the comparison is descriptive, for a run that measured both", () => {
    const text = methodsParagraph(run({ object_homogeneity: true, point_pattern: true }), [analysis], null, [], { conditions: [["A", 4], ["B", 4]] });
    expect(text).toMatch(/The spatial statistics were compared with one another over the samples: Spearman's rank correlation \(ρ\) of each of .+ against .+, over the samples with both values \(at least three\), and of .+ against their consensus \(each sample's mean z-score over the statistics, each turned so that higher is more clustered\)\./);
    expect(text).toContain("Spacing over the field (Clark–Evans), which falls as objects cluster, is also given turned (aligned ρ), so that a positive ρ agrees with clustering.");
    expect(text).toContain("tell the two conditions apart was given as the area under the ROC curve (0.5 is chance, 1 separates every pair of samples).");
    expect(text).toContain("These comparisons are descriptive: no p-value was computed for them, and they enter no correction.");
  });

  it("gives no ROC area for other than two conditions", () => {
    const text = methodsParagraph(run({ object_homogeneity: true, point_pattern: true }), [analysis], null, [], { conditions: [["A", 4], ["B", 4], ["C", 4]] });
    expect(text).toContain("The spatial statistics were compared");
    expect(text).not.toContain("ROC");
  });

  it("says nothing of it for a run that measured only one of the two", () => {
    for (const extra of [{ object_homogeneity: true }, { point_pattern: true }, {}]) expect(methodsParagraph(run(extra), [analysis])).not.toContain("spatial statistics were compared");
  });
});
