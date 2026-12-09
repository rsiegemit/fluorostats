// For tests only: the analyses' output files as `GET /api/analyses` serves them (each
// driver's OUTPUT_FILES, quant's cli.QUANT_OUTPUTS; tests/test_gui_commands.py checks the
// server side). The app reads them from the catalog, never from here.

import type { Analysis, AnalysisId } from "@/api/types";

const QUANT = { per_sample: "per_file.csv", group_summary: "per_condition.csv", comparisons: "plots/pvalues.csv", failures: "failures.csv", objects: "objects.csv" };

export const TEST_OUTPUTS: Record<AnalysisId, Record<string, string>> = {
  domains: {
    per_sample: "domains_per_stack.csv",
    per_object: "domains_per_domain.csv",
    partition: "domains_depth_partition.csv",
    group_summary: "domains_group_summary.csv",
    comparisons: "contrasts.csv",
  },
  depth: { stack_profiles: "depth_profiles_long.csv", per_sample: "auc_per_stack.csv", profiles: "group_depth_summary.csv", comparisons: "contrasts.csv" },
  viability: {
    per_sample: "viability_per_stack.csv",
    group_summary: "viability_group_summary.csv",
    comparisons: "contrasts.csv",
    stack_depth_profiles: "viability_depth_per_stack.csv",
    depth_profiles: "viability_depth_group.csv",
  },
  quant3d: QUANT,
  quant2d: QUANT,
};

/** A catalog of every analysis with only its id and output files, for the functions that read those. */
export const TEST_CATALOG = (Object.keys(TEST_OUTPUTS) as AnalysisId[]).map((id) => ({ id, outputs: TEST_OUTPUTS[id] }) as Analysis);
