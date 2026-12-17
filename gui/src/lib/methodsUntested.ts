// The comparisons a run did not test, measure by measure, for its Methods: how many of each measure's pairs had no p,
// and the reasons its comparisons table gives (`methods.ts` statsSentence and quantTestSentence say them).

import type { Analysis } from "@/api/types";
import { listed, upperFirst, numberWord } from "./format";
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
  // the measures with the same counts and the same reason share a sentence ("A, B and C were each tested for 15 of the 21 pairs;
  // the other 6 were not tested (fewer than two samples with a value)."); those not tested at all share one by their reason alone
  const items: { key: string; names: string[]; tested: number; untested: number; what: string; why: string }[] = [];
  for (const u of untested ?? []) {
    const info = metricInfo(u.metric, analysis?.id);
    const name = inProse(info.label); // a label that is a place ("In the largest piece") by its noun (r15 depth walk N4)
    const censored = censoringSaid && u.reasons.length > 0 && u.reasons.every((r) => CENSORED.test(r));
    // the tests' shorthand for a group below the minimum n ("n<2") in words, as the tables say it (r13 corr L5)
    // and a twin's ("same values as …") with the measure it names, which the family counts in its place (r15 correctness N4)
    const reasons = u.reasons
      .map((r) => reasonInWords(r, u.metric, analysis?.id, !!info.perWindow).replace(/\bn<(\d+)/g, (_, n: string) => `fewer than ${numberWord(Number(n))} samples with a value`))
      .join("; ");
    const why = censored ? ", as the censoring rule above says" : u.reasons.length ? ` (${reasons})` : "";
    const what = info.perWindow ? "comparisons" : "pairs";
    const key = u.tested === 0 ? `none|${why}` : `${u.tested}|${u.untested}|${what}|${why}`;
    const same = items.find((i) => i.key === key);
    if (same) same.names.push(name);
    else items.push({ key, names: [name], tested: u.tested, untested: u.untested, what, why });
  }
  return items
    .map((i) => {
      const names = upperFirst(listed(i.names));
      if (i.tested === 0) return `${names} ${be(...i.names)} not tested${i.why}.`;
      const each = i.names.length > 1 ? "were each" : be(...i.names);
      return `${names} ${each} tested for ${i.tested} of the ${i.tested + i.untested} ${i.what}; the other ${i.untested} ${i.untested === 1 ? "was" : "were"} not tested${i.why}.`;
    })
    .map((s) => ` ${s}`)
    .join("");
}

/** "was" or "were" for the measures named (shortcut: a plural-looking first or last word, so "Junctions" and "Objects counted"
    agree and a measure like "Coverage unevenness" does not; a label of another shape reads "was", when a catalogue flag is needed). */
export function be(...names: string[]): "was" | "were" {
  const plural = (word: string | undefined) => !!word && /s$/.test(word) && !/(ss|us|is)$/.test(word);
  const words = (n: string) => n.replace(/\([^()]*\)/g, "").trim().split(/\s+/);
  return names.length > 1 || names.some((n) => plural(words(n)[0]) || plural(words(n).at(-1))) ? "were" : "was";
}
