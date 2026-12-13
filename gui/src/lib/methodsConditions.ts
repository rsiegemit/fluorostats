// The Methods sentence on a run's conditions: each one's n, its extra fields, and the control the user named.
// `methods.ts` joins it with the analysis's other sentences.

import { conditionName } from "./metrics";
import { countWord, fileNames, list } from "./methods";
import { failedWhy } from "./methodsUntested";
import type { Condition } from "./record";

/** The conditions and their n; extra fields as the analysis treats them: measured but kept out of the means and tests, or (`measured` false, a 2D or 3D run) recorded with their condition and not measured; `failed`: extra fields the run could not measure, and why. */
export function conditionsSentence(conditions: Condition[], measured = true, failed: readonly { file: string; error: string }[] = []): string {
  if (conditions.length === 0) return "";
  const parts = conditions.map((c) => `${conditionName(c.name)} (n = ${c.primary})`);
  const aux = conditions.reduce((a, c) => a + c.aux, 0) - (measured ? failed.length : 0);
  let text = `Conditions: ${list(parts)}.`;
  // the control the user named is said, as the board's "Against the control" and the run's title say it (r13 walk-6 M8)
  const control = conditions.find((c) => c.control);
  if (control && conditions.length > 1) text += ` ${conditionName(control.name)} was taken as the control (for display only; it does not change the tests).`;
  if (aux > 0) {
    const fate = measured ? "analysed but excluded from the condition means and tests" : "recorded with their condition but not measured";
    text += ` ${countWord(aux)} additional ${aux === 1 ? "field was" : "fields were"} ${fate}.`;
  }
  if (measured && failed.length) {
    const why = [...new Set(failed.map((f) => failedWhy(f.error)).filter(Boolean))];
    const n = failed.length;
    text += ` ${countWord(n)} additional ${n === 1 ? "field" : "fields"}${fileNames(failed.map((f) => f.file))} ${n === 1 ? "was" : "were"} recorded but could not be measured${why.length ? ` (${why.join("; ")})` : ""}.`;
  }
  return text;
}
