// The depth analysis's Methods sentences on its stacks: how far its blanks and AUC windows reach, and how its λ fits
// fared (right-censored, not accepted). `depthSentences` (methods.ts) joins them.

import type { Analysis } from "@/api/types";
import { windowsForDepth } from "./aucWindows";
import { fmtNumber } from "./format";
import { countWord, list } from "./methods";
import type { RecordView, ShortBlank } from "./record";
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

/** How right-censored λ was treated, with how many stacks it applied to when the per-stack table was read. */
export function censoredSentence(censored: number | null): string {
  const rule =
    "A well-fitting λ longer than the stack is deep was treated as right-censored (λ beyond the depths sampled, not missing): such stacks have no λ value and are left out of the λ means and tests, which therefore rest on the measured stacks alone; the AUC, which is not censored, compares them.";
  // unknown (a preview, or a run whose table was not read): nothing said about stacks that may not exist
  if (censored === null) return "";
  if (censored === 0) return "No stack's λ lay beyond the depths sampled (none was right-censored).";
  return `${rule} λ was right-censored in ${countWord(censored).toLowerCase()} ${censored === 1 ? "stack" : "stacks"}.`;
}

/** A per-stack table's count of stacks with no accepted λ fit (`lambda_fit_ok` not 1), λ beyond the stack (`lambda_censored`) aside, of its rows; null without that column. */
export function rejectedFits(columns: readonly string[], rows: readonly (readonly unknown[])[]): { n: number; of: number } | null {
  const [ok, beyond] = [columns.indexOf("lambda_fit_ok"), columns.indexOf("lambda_censored")];
  if (ok < 0) return null;
  const accepted = (v: unknown) => v === 1 || v === true || (typeof v === "string" && /^(1|true)$/i.test(v));
  return { n: rows.filter((r) => !accepted(r[ok]) && (beyond < 0 || r[beyond] !== "above")).length, of: rows.length };
}

/** How many stacks' fits were not accepted, those with λ beyond the stack aside: " (no accepted fit for 3 of 26 stacks)"; "" when not read. */
export function rejectedPhrase(rejected: { n: number; of: number } | null | undefined): string {
  if (!rejected || rejected.of === 0) return "";
  if (rejected.n === 0) return ` (every stack's fit was accepted)`;
  return ` (no accepted fit for ${rejected.n} of ${rejected.of} ${rejected.of === 1 ? "stack" : "stacks"}, λ beyond the stack aside)`;
}

/** A window's [start, end] in µm, or null for the full-depth window or one not recorded as two numbers. */
const bounds = (w: unknown): [number, number] | null => (Array.isArray(w) && w.length === 2 && w.every((x) => typeof x === "number") ? [w[0] as number, w[1] as number] : null);

/**
 * How a depth run's AUC windows met its stacks' depths (`stack_depth_um`, recorded by the run): set from the shallowest
 * stack (the analysis's default windows fitted to it, `windowsForDepth`), a window reaching past the shallowest stack,
 * and a full-depth window over stacks of different depths; "" when every window lies within every stack, or the
 * depths were not recorded.
 */
export function windowsReachSentence(r: RecordView, windows: unknown, analysis: Analysis | undefined): string {
  const d = r.stackDepths;
  if (!d || !Array.isArray(windows)) return "";
  const defaults = analysis?.params.find((p) => p.name === "auc_windows_um")?.default;
  const fit = windowsForDepth(defaults, d.shallowest);
  const fitted = Array.isArray(defaults) && fit !== defaults && JSON.stringify(fit) === JSON.stringify(windows);
  const numeric = windows.map(bounds).filter((b): b is [number, number] => b !== null);
  const range = (b: readonly [number, number]) => `${pyG(b[0])}–${pyG(b[1])}`;
  const sentences: string[] = [];
  if (fitted) {
    const parts = numeric.length === 2 ? ["half its depth", "its depth"] : ["its depth"];
    const shown = list((defaults as unknown[]).map(bounds).filter((b): b is [number, number] => b !== null).map(range));
    sentences.push(`The AUC windows were set from the shallowest stack, ${pyG(d.shallowest)} µm deep (${list([...parts, "the full profile"])}), as the default windows (${shown} µm) do not all lie within it.`);
  } else {
    const past = numeric.filter((b) => b[1] > d.shallowest).map((b) => `${range(b)} µm`);
    if (past.length) {
      const which = past.length === 1 ? `The ${past[0]} window reaches` : `The ${list(past)} windows reach`;
      sentences.push(`${which} past the shallowest stack (${pyG(d.shallowest)} µm deep): each stack's area covers only the depth it reaches, so those areas are over different depths.`);
    }
  }
  const full = windows.some((w) => windowLabelOf(w) === "full");
  // depths a few slices apart are one protocol (as Experiment's note on mixed depths)
  if (full && d.deepest - d.shallowest > 0.05 * d.deepest) sentences.push(`The full-depth window spans each stack's own depth (${pyG(d.shallowest)}–${pyG(d.deepest)} µm), so its areas are over different depths.`);
  return sentences.join(" ");
}
