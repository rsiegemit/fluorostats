// Plan sample size, in words: what the power command's curve says for one pair. The
// curve (power_curve.csv) is the command's; this only reads it at the chosen chance.

import { belowAlpha, fmtPercent, MISSING, countWord } from "@/lib/format";
import type { Fact } from "./compare";
import { inProse, metricInfo } from "@/lib/metrics";
import { minimumP, type MetricSpec, type StripGroup } from "../summaryModel";
import { familyText, SIGNIFICANT, statText, type TestFamily } from "./words";

export interface CurvePoint {
  n: number;
  power: number;
}

/** The conditions Plan can pair: those with a sample that has a value (the power command resamples them). */
export const planNames = (groups: readonly Pick<StripGroup, "name" | "n">[]): string[] => groups.filter((g) => g.n > 0).map((g) => g.name);

/** The samples per condition the curve first reaches `target` at; null when it never does. */
export const neededN = (points: readonly CurvePoint[], target: number): number | null => points.find((p) => p.power >= target)?.n ?? null;

/** The most samples per condition Plan can simulate up to: 12 at first, more for a noisy measure that needs them. */
export const PLAN_UP_TO = [12, 20, 30, 50] as const;

/** The planned sizes the power command simulates, up to `upTo` per condition: every size from 3 to 12, then in steps. */
export const planSizes = (upTo: number): number[] => [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 20, 25, 30, 40, 50].filter((n) => n <= upTo);

const pct = (v: number) => fmtPercent(v, 0).replace(" %", "\u00a0%");

/** From this simulated chance a clear result is all but certain: said so, never "about a 100 % chance" (walk-2 L4). */
const ALMOST_SURE = 0.99;

/** "a 60 % chance", "an 80 % chance". */
const chance = (v: number) => `${/^(8|11|18)/.test(pct(v)) ? "an" : "a"} ${pct(v)} chance`;

/** "would give about a 60 % chance of a clear result", or from 99 % "would almost certainly (≥ 99 %) give a clear result". */
const wouldGive = (v: number, only = "") => (v >= ALMOST_SURE ? `would almost certainly (≥\u00a0${pct(ALMOST_SURE)}) give a clear result` : `would give ${only}about ${chance(v)} of a clear result`);


/** The settings the power command is sent: the level a simulated test must reach, the experiments per size, the chance the answer is for. */
const PLAN_ALPHA = SIGNIFICANT;
export const PLAN_N_BOOT = 1000;
export const PLAN_TARGET = 0.8;

/** One choice of what a simulated test is corrected for: the level and switch sent, and what "clear" then means. */
export interface PlanCorrection {
  id: "run" | "single" | "measures";
  label: string;
  /** The level each simulated test must reach. */
  alpha: number;
  /** BH across the measures sent, in every simulated experiment (the command's --fdr). */
  fdr: boolean;
  meaning: string;
}

/**
 * The corrections Plan offers, the run's own first when it corrected: Benjamini–Hochberg
 * across the measure's `family` of tests, which a single simulated pair meets only below
 * α / n when no other test differs (its strictest case, stated as such); a single test;
 * or BH across the `nMeasures` measures tested, for this pair only.
 */
export function planCorrections(family: TestFamily, nMeasures: number): PlanCorrection[] {
  const single: PlanCorrection = { id: "single", label: "None (a single test)", alpha: PLAN_ALPHA, fdr: false, meaning: `p < ${PLAN_ALPHA} in a single test` };
  const strict = PLAN_ALPHA / family.n;
  const run: PlanCorrection = {
    id: "run",
    label: `As in this run (Benjamini–Hochberg, ${family.n} tests)`,
    alpha: strict,
    fdr: false,
    meaning: `q < ${PLAN_ALPHA} after the Benjamini–Hochberg correction over ${familyText(family)}, which at worst (when no other test differs) means p < ${statText(strict)}`,
  };
  const measures: PlanCorrection = {
    id: "measures",
    label: `Benjamini–Hochberg across ${nMeasures} measures, this pair`,
    alpha: PLAN_ALPHA,
    fdr: true,
    meaning: `q < ${PLAN_ALPHA} across the ${nMeasures} measures tested, for this pair alone`,
  };
  // across the measures is the run's own family when the run made one test per measure: offered once (r9 cells I9)
  const same = family.n > 1 && family.n === nMeasures;
  return [...(family.n > 1 ? [run] : []), single, ...(nMeasures > 1 && !same ? [measures] : [])];
}

/** A pilot of at most this many samples per condition is small: power planned from it tends to come out too high. */
export const SMALL_PILOT_N = 5;

/** The honest line under a plan from a small pilot (`SMALL_PILOT_N`), given each condition's pilot samples; null for a larger pilot. */
export function pilotCaveat(pilots: readonly number[]): string | null {
  if (pilots.length === 0 || Math.min(...pilots) > SMALL_PILOT_N) return null;
  const [lo, hi] = [Math.min(...pilots), Math.max(...pilots)];
  return `Planned from a small pilot (n = ${lo === hi ? lo : `${lo}–${hi}`} per condition): treat this as a rough guide, since a pilot this small tends to overstate power.`;
}

/**
 * How far a simulated chance may be off by chance alone: two Monte Carlo standard errors of `PLAN_N_BOOT`
 * simulated experiments, "± 2.5 points of 1,000 simulated experiments" (r1 C5).
 */
export function simulationError(power: number): string {
  const se = Math.sqrt((power * (1 - power)) / PLAN_N_BOOT);
  const runs = PLAN_N_BOOT.toLocaleString("en-US");
  // every or no simulated experiment found it: said so, never "± 0.0 points" (r13 walk-6 L21)
  const points = (2 * se * 100).toFixed(1);
  if (Number(points) === 0) return `found in ${power > 1 - power ? "all" : "none"} of ${runs} simulated experiments`;
  return `± ${points} points of ${runs} simulated experiments`;
}

/** Whether `n` is the smallest size the curve tried: the target may then be reached with fewer still. */
const atSmallest = (points: readonly CurvePoint[], n: number) => points.length > 0 && n <= Math.min(...points.map((p) => p.n));

/** The verdict: how many samples per condition give the chosen chance of a clear result ("or fewer" when the smallest size tried already does). */
export function planVerdict(points: readonly CurvePoint[], target: number): string {
  const n = neededN(points, target);
  // the simulated chance at that size, never the target it passed (r10 cells I-k: "80 %" where the simulation gave 100 %)
  const at = points.find((p) => p.n === n)?.power ?? target;
  if (n !== null && atSmallest(points, n)) return `${countWord(n)} or fewer samples per condition ${wouldGive(at)} (already at the smallest size tried), if the difference is as large as the one measured.`;
  if (n !== null) return `${countWord(n)} samples per condition ${wouldGive(at)}, if the difference is as large as the one measured.`;
  const last = points[points.length - 1];
  if (!last) return "The simulation gave no estimate.";
  return `Even ${last.n} samples per condition ${wouldGive(last.power, "only ")}, if the difference is as large as the one measured.`;
}

/**
 * Why the curve is at 0 for its smallest sizes, when it is: "With 5 per condition or fewer the smallest
 * exact p is 0.0079, above 0.0028, so no experiment that size can be clear." Null when every size can.
 */
export function floorText(points: readonly CurvePoint[], alpha: number): string | null {
  const blocked = points.filter((p) => !belowAlpha(minimumP(p.n, p.n), alpha));
  if (!blocked.length) return null;
  const n = Math.max(...blocked.map((p) => p.n));
  return `With ${n} per condition${blocked.length > 1 ? " or fewer" : ""} the smallest exact p is ${statText(minimumP(n, n))}, not below ${statText(alpha)}, so no experiment that size can be clear, however large the difference.`;
}

/** Why the simulation could not run: the power command's own reason, with the measure's column, and any other a
    reason names ("n_live"), in words (r13 walk-3 R13-2). */
export function planFailure(reason: string, metric: Pick<MetricSpec, "column" | "label">): string {
  const said = reason
    .trim()
    .replace(/\.$/, "")
    .replaceAll(metric.column, inProse(metric.label))
    .replace(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g, (column) => inProse(metricInfo(column).label));
  return said ? `The simulation could not run: ${said}.` : "The simulation could not run.";
}

/** The facts: n for the chosen chance, n for 95 %, and the chance with the samples there are now. */
export function planFacts(points: readonly CurvePoint[], target: number, nA: number, nB: number, alpha = PLAN_ALPHA): Fact[] {
  const at = (n: number | null, chance: number): Fact => ({
    value: n === null ? `over ${points[points.length - 1]?.n ?? MISSING}` : atSmallest(points, n) ? `${n} or fewer` : String(n),
    label: `samples per condition for ${pct(chance)}`,
  });
  const facts = [at(neededN(points, target), target)];
  if (target < 0.95) facts.push(at(neededN(points, 0.95), 0.95));
  return [...facts, ...chanceNow(points, nA, nB, alpha)];
}

/**
 * The chance with the samples there are: none at all when the exact test cannot reach
 * `alpha` with these sizes (as Compare says), the curve's point when both conditions
 * have the same number; nothing when they differ, since the curve is of equal sizes.
 */
function chanceNow(points: readonly CurvePoint[], nA: number, nB: number, alpha: number): Fact[] {
  if (!belowAlpha(minimumP(nA, nB), alpha)) return [{ value: pct(0), label: `chance now: with ${nA} and ${nB} samples no test can reach p < ${statText(alpha)}` }];
  const now = nA === nB ? points.find((p) => p.n === nA) : undefined;
  // a simulated chance, never an exact one: "about", with its Monte Carlo error (corr 15.2)
  return now ? [{ value: `about ${pct(now.power)}`, label: `chance now, with ${nA} samples each (${simulationError(now.power)})` }] : [];
}
