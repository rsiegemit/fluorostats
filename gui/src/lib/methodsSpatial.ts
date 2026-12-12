// The Methods sentence on the comparison of a run's spatial statistics (the Summary's "Do the spatial statistics
// agree?", `SpreadSection`): what is compared and how, from the measures the run switched on and the catalog's names.

import type { Analysis } from "@/api/types";
import { alignedRho } from "@/features/results/spreadModel";
import { list } from "./methods";
import { inProse, metricInfo } from "./metrics";
import type { Obj, RecordView } from "./record";

/** The settings whose measures are compared: the spread (its first measure, the Gini) against each clustering statistic. */
const SPREAD = "object_homogeneity";
const CLUSTERING = "point_pattern";

/** How a run that measured both its objects' spread and their clustering compared the two, or "" for any other run. */
export function spatialAgreementSentence(r: RecordView, m: Obj, analysis: Analysis | undefined): string {
  if (m[SPREAD] !== true || m[CLUSTERING] !== true || !analysis) return "";
  const reference = analysis.optional_metrics?.[SPREAD]?.[0];
  const others = analysis.optional_metrics?.[CLUSTERING] ?? [];
  if (!reference || others.length === 0) return "";
  const name = (column: string) => inProse(metricInfo(column, analysis.id).label);
  const falls = others.filter((c) => alignedRho(c, 1) === -1);
  const one = falls.length === 1;
  const turned = falls.length ? ` ${list(falls.map(name)).replace(/^./, (c) => c.toUpperCase())}, which ${one ? "falls" : "fall"} as objects cluster, ${one ? "is" : "are"} also given turned (aligned ρ), so that a positive ρ agrees with clustering.` : "";
  const conditions = r.conditions.length || r.counted?.length || 0;
  const apart = conditions === 2 ? ` How well ${name(reference)} and each statistic tell the two conditions apart was given as the area under the ROC curve (0.5 is chance, 1 separates every pair of samples).` : "";
  return (
    `The spatial statistics were compared with one another over the samples: Spearman's rank correlation (ρ) of each of ${list(others.map(name))} against ${name(reference)}, ` +
    `over the samples with both values (at least three), and of ${name(reference)} against their consensus (each sample's mean z-score over the statistics, each turned so that higher is more clustered).` +
    `${turned}${apart} These comparisons are descriptive: no p-value was computed for them, and they enter no correction.`
  );
}
