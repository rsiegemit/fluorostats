// A measure whose values are, sample by sample, those of a measure before it is the same test: the run tests the first
// only and lists the other not tested, its reason naming the first (`stats.SAME_VALUES_REASON`, r15 correctness N4).
// Every view says that reason in words, through here.

import { inProse, metricInfo } from "./metrics";
import type { AnalysisId } from "@/api/types";

const SAME_VALUES = /^same values as (.+)$/;

/** The column a test's `reason` names as holding the very values of its `metric` (a per-window test's: that window of
    the same measure), or null for any other reason. */
export function sameValuesColumn(reason: string | undefined, metric: string, perWindow = false): string | null {
  const named = SAME_VALUES.exec((reason ?? "").trim())?.[1];
  if (!named) return null;
  return perWindow ? `${metric}_${named}` : named;
}

/** That reason in words, the measure by its label: "the same values as junctions in every sample, which is tested in its place". */
export function sameValuesWords(column: string, analysis?: AnalysisId | null): string {
  return `the same values as ${inProse(metricInfo(column, analysis).label)} in every sample, which is tested in its place`;
}

/** A `reason` as said to the reader: a twin's in words (`sameValuesWords`), any other as the run wrote it. */
export function reasonInWords(reason: string, metric: string, analysis?: AnalysisId | null, perWindow = false): string {
  const column = sameValuesColumn(reason, metric, perWindow);
  return column ? sameValuesWords(column, analysis) : reason;
}
