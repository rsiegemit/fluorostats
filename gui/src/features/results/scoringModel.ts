// A segmentation scored against a ground truth (validation.csv, validation_ap.csv, validation_summary.csv,
// validation_paired.csv), read for its Results views. Pure functions; every number is the table's own.

import { type Scalar, type Table } from "@/api/types";
import { fmtValue, MISSING } from "@/lib/format";
import { qText } from "./board/words";
import type { DotRow } from "./DotChart";
import { CI_WORDS } from "@/lib/copy";
import { columnLabel } from "@/lib/columnLabel";
import { num, str } from "./tableCells";
import { signed } from "./estimates";

/** The scores of validation.csv, each a share from 0 to 1, in reading order, named as the tables name them. */
export const SCORES: { column: string; label: string }[] = ["dice", "f1", "precision", "recall", "mean_iou", "mAP", "f1_iou50_90"].map((column) => ({ column, label: columnLabel(column, null) }));

export function scoreRows(t: Table): DotRow[] {
  const r = t.rows[0];
  if (!r) return [];
  // the strict mean F1 only when the run was asked for it (--strict-f1): never "not measured" on a run that did not
  return SCORES.filter((s) => s.column !== "f1_iou50_90" || t.columns.includes(s.column)).map((s) => {
    const value = num(t, r, s.column);
    return { key: s.column, label: s.label, value, note: value === null ? "not measured" : signed(value) };
  });
}

/** The object counts of validation.csv: matched, missed and extra objects. */
export function objectCounts(t: Table): { tp: number | null; fp: number | null; fn: number | null; iou: number | null } {
  const r = t.rows[0] ?? [];
  return { tp: num(t, r, "tp"), fp: num(t, r, "fp"), fn: num(t, r, "fn"), iou: num(t, r, "iou_threshold") };
}

/** A score's name in words ("F1 (objects found)"), or its column when it is not one of the scores. */
const scoreLabel = (column: string) => SCORES.find((s) => s.column === column)?.label ?? column;
/** A score's short name, for sentences: "F1", "Dice". */
const scoreShort = (column: string) => scoreLabel(column).replace(/ \(.*\)$/, "");

/** The answer of one image's scores, in words: what was found, then F1 and Dice at the overlap asked. */
export function validationVerdict(t: Table): string {
  const r = t.rows[0];
  if (!r) return "";
  const { tp, fp, fn, iou } = objectCounts(t);
  const truth = tp !== null && fn !== null ? tp + fn : null;
  return `Found ${tp ?? MISSING} of ${truth ?? MISSING} true objects, with ${fp ?? MISSING} extra (F1 ${fmtValue(num(t, r, "f1"))}, Dice ${fmtValue(num(t, r, "dice"))} at an overlap of ${iou ?? MISSING}).`;
}

/** How a folder's images were paired with their ground truths, when not all by name: the pairs guessed from their order
    in the folder (validation.csv's `paired_by`), and the images left with no partner (run_config's `unmatched`); "" when none. */
export function pairingNote(t: Table, unmatched: unknown): string {
  const guessed = t.rows.filter((r) => str(t, r, "paired_by") === "position").map((r) => `${str(t, r, "pred")} with ${str(t, r, "truth")}`);
  const lone = (k: string) => (unmatched && typeof unmatched === "object" && Array.isArray((unmatched as Record<string, unknown>)[k]) ? ((unmatched as Record<string, unknown[]>)[k] ?? []).map(String) : []);
  const [pred, truth] = [lone("pred"), lone("truth")];
  return [
    guessed.length ? `Paired by their order in the folder, as their names say nothing: ${guessed.join("; ")}.` : "",
    pred.length ? `Not scored, with no ground truth: ${pred.join(", ")}.` : "",
    truth.length ? `Ground truths with no segmentation: ${truth.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Whether validation.csv scored a whole folder (a row per image, with its condition). */
export const isBatch = (t: Table) => t.columns.includes("condition");

/** The summary's name for every image together (`validate_batch.ALL_IMAGES`). */
export const ALL_IMAGES = "all";

const interval = (low: number | null, high: number | null) => (low !== null && high !== null ? `${signed(low)} to ${signed(high)}` : null);

/** "1 image", "12 images", or "— images" when the table does not say. */
const imagesText = (n: number | null) => (n === null ? `${MISSING} images` : `${n} ${n === 1 ? "image" : "images"}`);

/** A whole folder's answer: F1 and Dice over every image, each mean with its 95% interval (validation_summary.csv). */
export function batchVerdict(summary: Table, iou: number | null): string {
  const all = summary.rows.filter((r) => str(summary, r, "condition") === ALL_IMAGES);
  const of = (m: string) => all.find((r) => str(summary, r, "measure") === m);
  const f1 = of("f1");
  if (!f1) return "";
  // below the bootstrap's minimum of images there is no interval, and the table says why (`ci_note`)
  const ci = (r: Scalar[]) => interval(num(summary, r, "ci_low"), num(summary, r, "ci_high"));
  const ciText = (r: Scalar[]) => (ci(r) ? `${CI_WORDS} CI ${ci(r)}` : str(summary, r, "ci_note") || `${CI_WORDS} CI —`);
  const dice = of("dice");
  const tail = dice ? `; Dice ${fmtValue(num(summary, dice, "mean"))} (${ci(dice) ?? (str(summary, dice, "ci_note") || MISSING)})` : "";
  return `F1 ${fmtValue(num(summary, f1, "mean"))} (${ciText(f1)}) over ${imagesText(num(summary, f1, "n_images"))} at an overlap of ${iou ?? MISSING}${tail}.`;
}

/** validation_summary.csv as dot-chart rows: each score's mean and interval, over every image and per condition. */
export function summaryScoreRows(summary: Table): DotRow[] {
  return summary.rows.map((r) => {
    const condition = str(summary, r, "condition");
    const [value, low, high] = [num(summary, r, "mean"), num(summary, r, "ci_low"), num(summary, r, "ci_high")];
    const n = num(summary, r, "n_images");
    // why a mean has no interval is said once under the chart (`summaryNoInterval`), never on every row (r15 quant walk S11)
    return { key: `${str(summary, r, "measure")}-${condition}`, label: scoreLabel(str(summary, r, "measure")), sub: condition === ALL_IMAGES ? "All images" : condition, value, low, high, note: value === null ? "not measured" : `${fmtValue(value)}, n = ${n ?? MISSING}` };
  });
}

/** validation_ap.csv of a folder: each condition's mean average precision at each overlap, overlaps in order. */
export function apByCondition(t: Table): DotRow[] {
  const sums = new Map<string, { iou: number; condition: string; total: number; n: number }>();
  for (const r of t.rows) {
    const [iou, ap] = [num(t, r, "iou_threshold"), num(t, r, "ap")];
    if (iou === null || ap === null) continue;
    const condition = str(t, r, "condition");
    const key = `${iou}|${condition}`;
    const prev = sums.get(key) ?? { iou, condition, total: 0, n: 0 };
    sums.set(key, { ...prev, total: prev.total + ap, n: prev.n + 1 });
  }
  return [...sums.values()]
    .sort((a, b) => a.iou - b.iou)
    .map((x) => ({ key: `ap-${x.iou}-${x.condition}`, label: `IoU ${x.iou.toFixed(2)}`, sub: x.condition, value: x.total / x.n, note: `${fmtValue(x.total / x.n)}, ${x.n} image${x.n === 1 ? "" : "s"}` }));
}

/** validation_paired.csv as dot-chart rows: each score's paired mean difference and its 95% interval. */
export function pairedRows(t: Table): DotRow[] {
  return t.rows.map((r) => {
    const [value, low, high] = [num(t, r, "mean_difference"), num(t, r, "ci_low"), num(t, r, "ci_high")];
    return { key: `paired-${str(t, r, "measure")}`, label: scoreLabel(str(t, r, "measure")), value, low, high, note: value === null ? MISSING : `${signed(value)} (${interval(low, high) ?? MISSING})` };
  });
}

/** The comparison's answer for F1 (else its first score), naming the `other` segmentation: a difference called clear only when its interval leaves out 0. */
export function pairedVerdict(t: Table, other = "the other segmentation"): string {
  const r = t.rows.find((x) => str(t, x, "measure") === "f1") ?? t.rows[0];
  if (!r) return "";
  const name = scoreShort(str(t, r, "measure"));
  const [d, low, high] = [num(t, r, "mean_difference"), num(t, r, "ci_low"), num(t, r, "ci_high")];
  const facts = `Wilcoxon ${qText(num(t, r, "p_value"), "p")}, n = ${num(t, r, "n_images") ?? MISSING} images`;
  const clear = d !== null && low !== null && high !== null && (low > 0 || high < 0);
  if (!clear) return `No clear difference in ${name} from ${other} (${signed(d)}, ${CI_WORDS} CI ${interval(low, high) ?? MISSING}; ${facts}).`;
  return `${name} is ${d > 0 ? "higher" : "lower"} here than in ${other}, by ${fmtValue(Math.abs(d))} (${CI_WORDS} CI ${interval(low, high)}; ${facts}).`;
}

/** validation_ap.csv: average precision at each overlap threshold. */
export function apRows(t: Table): DotRow[] {
  return t.rows.map((r, i) => {
    const iou = num(t, r, "iou_threshold");
    const value = num(t, r, "ap");
    return { key: `ap-${i}`, label: `IoU ${iou === null ? MISSING : iou.toFixed(2)}`, value, note: value === null ? MISSING : signed(value) };
  });
}
