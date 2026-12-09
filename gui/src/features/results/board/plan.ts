// Plan sample size, in words: what the power command's curve says for one pair. The
// curve (power_curve.csv) is the command's; this only reads it at the chosen chance.

import { fmtPercent } from "@/lib/format";
import type { Fact } from "./compare";

export interface CurvePoint {
  n: number;
  power: number;
}

/** The samples per condition the curve first reaches `target` at; null when it never does. */
export const neededN = (points: readonly CurvePoint[], target: number): number | null => points.find((p) => p.power >= target)?.n ?? null;

/** The planned sizes the power command simulates: 3 to 12 per condition. */
export const PLAN_NS = "3,4,5,6,7,8,9,10,11,12";

const pct = (v: number) => fmtPercent(v, 0).replace(" %", "\u202f%");

/** "a 60 % chance", "an 80 % chance". */
const chance = (v: number) => `${/^(8|11|18)/.test(pct(v)) ? "an" : "a"} ${pct(v)} chance`;

const WORDS = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
const count = (n: number) => WORDS[n] ?? String(n);

/** What a clear result means under the chosen correction. */
export const clearMeaning = (fdr: boolean) => (fdr ? "q < 0.05 across every measure of this run" : "p < 0.05 in a single test");

/** The verdict: how many samples per condition give the chosen chance of a clear result. */
export function planVerdict(points: readonly CurvePoint[], target: number): string {
  const n = neededN(points, target);
  if (n !== null) return `${count(n)} samples per condition would give ${chance(target)} of a clear result, if the difference is as large as the one measured.`;
  const last = points[points.length - 1];
  if (!last) return "The simulation gave no estimate.";
  return `Even ${last.n} samples per condition would give only ${chance(last.power)} of a clear result, if the difference is as large as the one measured.`;
}

/** The facts: n for the chosen chance, n for 95 %, and the chance with the samples there are now. */
export function planFacts(points: readonly CurvePoint[], target: number, nA: number, nB: number): Fact[] {
  const at = (n: number | null, chance: number): Fact => ({
    value: n === null ? `over ${points[points.length - 1]?.n ?? "—"}` : String(n),
    label: `samples per condition for ${pct(chance)}`,
  });
  const facts = [at(neededN(points, target), target)];
  if (target < 0.95) facts.push(at(neededN(points, 0.95), 0.95));
  const fewer = Math.min(nA, nB);
  const now = points.find((p) => p.n === fewer);
  if (now) facts.push({ value: pct(now.power), label: nA === nB ? `with the ${nA} samples each you have` : `at ${fewer} each, the fewer you have (${nA} and ${nB})` });
  return facts;
}
