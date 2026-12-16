// The comparisons a run did not test, measure by measure, for its Methods: how many of each measure's pairs had no p,
// and the reasons its comparisons table gives (`methods.ts` statsSentence and quantTestSentence say them).

import type { Analysis } from "@/api/types";
import { upperFirst, numberWord } from "./format";
import { inProse, metricInfo } from "./metrics";
import type { Condition } from "./record";
import { reasonInWords } from "./sameValues";

/** One measure's comparisons: how many were tested, how many not, and why not (the rows' `reason`s). */
export interface Untested {
  metric: string;
  tested: number;
  untested: number;
  reasons: string[];
}

/** The measures some of whose comparisons have no p, with how many of each and the reasons the table gives. */
export function untestedOf(rows: readonly { metric: string; p: number | null; reason?: string }[]): Untested[] {
  return [...new Set(rows.filter((r) => r.p === null && r.metric).map((r) => r.metric))].map((metric) => {
    const of = rows.filter((r) => r.metric === metric);
    const missing = of.filter((r) => r.p === null);
    return { metric, tested: of.length - missing.length, untested: missing.length, reasons: [...new Set(missing.map((r) => (r.reason ?? "").trim()).filter(Boolean))] };
  });
}

/** Live/Dead's refusal of a stack whose channel names show no live or dead dye (`viability` channel picking). */
const NO_DYE = /no channel name identifies the (live|dead) channel/;

/** Why a field could not be measured, in a Methods clause: never the engine's own message with its setting's name (r13 corr L4). */
export const failedWhy = (error: string): string => {
  const dye = NO_DYE.exec(error);
  return dye ? `no channel name identifies its ${dye[1]} dye` : error;
};

/** Why a run whose comparisons hold no test reports none: too few samples (two a side, `depth_contrasts.contrasts`), else that it saved none. */
export function untestedSentence(conditions: readonly Condition[]): string {
  return conditions.filter((c) => c.primary >= 2).length < 2
    ? "No pair of conditions was tested: a test needs at least two samples in each condition compared, and no two conditions had them."
    : "No pair of conditions was tested: the run saved no tests (its table of comparisons is empty), so no p-value is reported.";
}

/** A right-censored measure's reason for not being tested (`depth_contrasts.LAMBDA_CENSORED`). */
const CENSORED = /censored/;

/** The measures a run tested only for some of its comparisons, or not at all, each with how many and why, after a space; or "".
    `censoringSaid`: Methods has just stated the censoring rule, so a censored measure points to it rather than repeating it (r14 walk-2 L-d). */
export function untestedPairsSentence(untested: readonly Untested[] | undefined, analysis: Analysis | undefined, censoringSaid = false): string {
  return (untested ?? [])
    .map((u) => {
      const info = metricInfo(u.metric, analysis?.id);
      const name = upperFirst(inProse(info.label)); // a label that is a place ("In the largest piece") by its noun (r15 depth walk N4)
      const said = censoringSaid && u.reasons.length > 0 && u.reasons.every((r) => CENSORED.test(r));
      // the tests' shorthand for a group below the minimum n ("n<2") in words, as the tables say it (r13 corr L5)
      // and a twin's ("same values as …") with the measure it names, which the family counts in its place (r15 correctness N4)
      const reasons = u.reasons
        .map((r) => reasonInWords(r, u.metric, analysis?.id, !!info.perWindow).replace(/\bn<(\d+)/g, (_, n: string) => `fewer than ${numberWord(Number(n))} samples with a value`))
        .join("; ");
      const why = said ? ", as the censoring rule above says" : u.reasons.length ? ` (${reasons})` : "";
      if (u.tested === 0) return `${name} was not tested${why}.`;
      const what = info.perWindow ? "comparisons" : "pairs";
      return `${name} was tested for ${u.tested} of the ${u.tested + u.untested} ${what}; the other ${u.untested} ${u.untested === 1 ? "was" : "were"} not tested${why}.`;
    })
    .map((s) => ` ${s}`)
    .join("");
}
