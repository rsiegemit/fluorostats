// The depth analysis's Methods sentences on its stacks: how far its blanks and AUC windows reach, and how its λ fits
// fared (right-censored, not accepted). `depthSentences` (methods.ts) joins them.

import type { Analysis } from "@/api/types";
import { depthSpanText } from "./aucWindows";
import { fmtNumber, countWord, listed } from "./format";
import type { PixelUnits } from "./metrics";
import type { RecordView, ShortBlank } from "./record";
import { SAME_DEPTH, SAME_DEPTH_RULE } from "./sameDepth";
import { pyG, windowLabelOf } from "./windows";

/** "480" or "480–499.2": the span of some depths, one number when they agree. */
const span = (values: readonly number[]) => {
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  return lo === hi ? fmtNumber(lo, 1) : `${fmtNumber(lo, 1)}–${fmtNumber(hi, 1)}`;
};

/** Stacks deeper than their blank: past its last slice, that slice's level was subtracted (held), or "". */
export function shortBlankSentence(short: readonly ShortBlank[]): string {
  if (short.length === 0) return "";
  const which = short.length === 1 ? `For one stack (${short[0]!.stack})` : `For ${short.length} stacks`;
  const depths = `${short.length === 1 ? "blank" : "blanks"} to ${span(short.map((b) => b.blankDepth))} µm, ${short.length === 1 ? "stack" : "stacks"} to ${span(short.map((b) => b.stackDepth))} µm`;
  return `${which}, the blank did not reach the stack's full depth (${depths}); below the blank's last slice, that slice's level was subtracted.`;
}

/** How right-censored λ was treated, with how many stacks it applied to when the per-stack table was read; `full`: the run
    has a full-depth window, which compares only stacks of one depth (`windowsReachSentence`); `counted`: the count was said
    already (`rejectedPhrase`), so the rule alone. */
export function censoredSentence(censored: number | null, full = false, counted = false): string {
  const rule = `A well-fitting λ longer than the stack is deep was treated as right-censored: it lies beyond the depths sampled, so the stack has no λ value, though λ is not missing. A λ comparison involving a condition with censored stacks was not tested, since their order is unknown; λ was compared only between conditions whose stacks were all measured. The AUC is not censored and compares them all${full ? " (the full-depth AUC only between stacks of one depth)" : ""}.`;
  // unknown (a preview, or a run whose table was not read): nothing said about stacks that may not exist
  if (censored === null) return "";
  if (censored === 0) return "No stack's λ lay beyond the depths sampled (none was right-censored).";
  if (counted) return rule;
  return `${rule} λ was right-censored in ${countWord(censored).toLowerCase()} ${censored === 1 ? "stack" : "stacks"}.`;
}

/** A per-stack table's count of stacks with no accepted λ fit (`lambda_fit_ok` not 1), λ beyond the stack (`lambda_censored`) aside, of its rows; null without that column. */
export function rejectedFits(columns: readonly string[], rows: readonly (readonly unknown[])[]): { n: number; of: number } | null {
  const [ok, beyond] = [columns.indexOf("lambda_fit_ok"), columns.indexOf("lambda_censored")];
  if (ok < 0) return null;
  const accepted = (v: unknown) => v === 1 || v === true || (typeof v === "string" && /^(1|true)$/i.test(v));
  return { n: rows.filter((r) => !accepted(r[ok]) && (beyond < 0 || r[beyond] !== "above")).length, of: rows.length };
}

/** How many stacks' fits were not accepted, and how many more had λ beyond the stack (`censored`): "; 3 of 7 stacks had no
    accepted fit, and 1 more had λ beyond the stack (right-censored)"; "" when not read. */
export function rejectedPhrase(rejected: { n: number; of: number } | null | undefined, censored?: number | null): string {
  if (!rejected || rejected.of === 0) return "";
  const beyond = censored ? `, and ${censored} more had λ beyond the stack (right-censored)` : "";
  if (rejected.n === 0) return `; every stack's fit was accepted${censored ? `, ${censored} of them with λ beyond the stack (right-censored)` : ""}`;
  return `; ${rejected.n} of ${rejected.of} ${rejected.of === 1 ? "stack" : "stacks"} had no accepted fit${beyond}`;
}

/** A window's [start, end] in µm, or null for the full-depth window or one not recorded as two numbers. */
const bounds = (w: unknown): [number, number] | null => (Array.isArray(w) && w.length === 2 && w.every((x) => typeof x === "number") ? [w[0] as number, w[1] as number] : null);

/**
 * How a depth run's AUC windows met its stacks: fitted to the shallowest counted stack (the depth the run recorded,
 * `auc_windows_fitted_to_um`, which Experiment fits its default windows to), a window reaching past the shallowest
 * stack, and a full-depth window over stacks of different depths (`stack_depth_um`): with the run's tests read
 * (`refused`), the rule it compared full depths by and what it left untested; "" for a run that recorded neither, or
 * whose windows lie within every stack. `units`: the stacks record no pixel size (true) or no z-step (`"slices"`, depth runs
 * read it from the notes' axes), so the default windows (set in µm) were applied as the same numbers in pixels or slices, and are said so (r15 depth walk G-7; r38 app-real N-1).
 */
export function windowsReachSentence(r: RecordView, windows: unknown, analysis: Analysis | undefined, refused: DepthRefusals | null = null, units: PixelUnits = false): string {
  if (!Array.isArray(windows)) return "";
  const d = r.stackDepths;
  const numeric = windows.map(bounds).filter((b): b is [number, number] => b !== null);
  const range = (b: readonly [number, number]) => `${pyG(b[0])}–${pyG(b[1])}`;
  const sentences: string[] = [];
  const defaults = analysis?.params.find((p) => p.name === "auc_windows_um")?.default;
  // an older record holds the depth fitted to beside the default windows it did not change: nothing was fitted
  const isDefault = Array.isArray(defaults) && JSON.stringify(defaults) === JSON.stringify(windows);
  if (r.windowsFittedTo !== null && !isDefault) {
    const shown = Array.isArray(defaults) ? listed(defaults.map(bounds).filter((b): b is [number, number] => b !== null).map(range)) : "";
    // the full profile is never fitted: only the windows with an end are (r13 walk-2 L24)
    const ranges = numeric.length ? ` (${listed(numeric.map(range))} µm)` : "";
    sentences.push(`The AUC windows${ranges} were fitted to the shallowest stack, ${pyG(r.windowsFittedTo)} µm deep, as the default windows${shown ? ` (${shown}${units ? `, in ${units === "slices" ? "slices" : "pixels"} here` : " µm"})` : ""} do not all lie within it.`);
  } else if (d) {
    const past = numeric.filter((b) => b[1] > d.shallowest).map((b) => `${range(b)} µm`);
    if (past.length) {
      const which = past.length === 1 ? `The ${past[0]} window reaches` : `The ${listed(past)} windows reach`;
      sentences.push(`${which} past the shallowest stack (${pyG(d.shallowest)} µm deep): each stack's area covers only the depth it reaches, so the areas span different depths.`);
    }
  }
  if (windows.some((w) => windowLabelOf(w) === "full")) sentences.push(fullDepthSentence(d, refused));
  return sentences.filter(Boolean).join(" ");
}

/** A depth run's full-depth comparisons it did not test because its stacks differ in depth (`depths differ`; the test
    across all conditions says its own refusal, `omnibusSentence`). */
interface DepthRefusals {
  pairs: number;
}

/** The full-depth window's rule: areas compared only between stacks of one depth, and what the run left untested by it. */
function fullDepthSentence(d: RecordView["stackDepths"], refused: DepthRefusals | null): string {
  // the stacks' span, when given, in the rule's one parenthesis, never a second one beside it (r13 corr L10)
  const ruleWith = (more = "") => `Full-depth areas were compared only between conditions whose stacks reach one depth (${SAME_DEPTH_RULE}${more})`;
  const rule = ruleWith();
  const spans = d && d.deepest - d.shallowest > 0;
  if (refused && refused.pairs > 0) {
    const n = refused.pairs;
    const span = spans ? `; the stacks reach ${depthSpanText(d.shallowest, d.deepest)} µm` : "";
    return `${ruleWith(span)}; ${n} full-depth ${n === 1 ? "comparison was" : "comparisons were"} not tested for that reason.`;
  }
  // the run's tests not read (a preview, an older run): the span, when it is more than a slice's rounding
  if (!refused && d && d.deepest - d.shallowest > SAME_DEPTH * d.deepest) return `The full-depth window spans each stack's own depth (${depthSpanText(d.shallowest, d.deepest)} µm); ${rule.charAt(0).toLowerCase()}${rule.slice(1)}.`;
  return "";
}

/** A short stack's reference, when some stack has no more slices than the reference asks: depth.normalize_to_surface keeps
    at least one slice beyond it, so averages the first (slices − 1); "" when every stack is deeper, or its slices are unknown. */
export function shortReference(nSurf: number | null, fewest: number | null | undefined): string {
  if (nSurf === null || fewest == null || fewest > nSurf) return "";
  const used = Math.max(1, fewest - 1);
  return ` (the first ${used === 1 ? "slice" : `${used} slices`} on the shortest stacks, of ${fewest} slices, so that a depth beyond the reference remains)`;
}

/** Whether a depth run's per-stack table, when read, holds no accepted λ: every stack's fit not accepted or beyond the stack. */
export const noAcceptedFit = (r: RecordView) => r.rejected != null && r.rejected.of - r.rejected.n - (r.censored ?? 0) <= 0;
