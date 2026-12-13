// A dose or time series among condition names: the quantity in each name ("4 h", "1 day", "10 nM"),
// the order a trend starts in, and each condition's step in the series, which its colour follows.

import { trendMinGroups } from "./trendMin";
import { type Quantity, quantitiesIn } from "./quantities";

/**
 * Each group's quantity in the series (`quantitiesIn`, units converted: "4 h" and "1 day" are 4 and 24 hours):
 * the first place in their names where the quantities differ ("Gel B 1.5%" → 1.5 %; "Run024", "Run024_c25" →
 * none, 25); none for a name without one there (a base material, a blank).
 */
export function seriesQuantities(groups: readonly string[]): (Quantity | null)[] {
  const all = groups.map(quantitiesIn);
  const at = (i: number) => all.map((qs) => qs[i] ?? null);
  const longest = Math.max(0, ...all.map((qs) => qs.length));
  const differ = (i: number) => new Set(at(i).map((q) => (q ? `${q.kind} ${q.value}` : null))).size > 1;
  const place = Array.from({ length: longest }, (_, i) => i).find(differ);
  return at(place ?? 0);
}

/** Each group's number in the series, in its kind's base unit (hours, mol/L, %, °C); none for a name without one. */
export const seriesNumbers = (groups: readonly string[]): (number | null)[] => seriesQuantities(groups).map((q) => q?.value ?? null);

/**
 * The order a trend starts in, for the user to check: the control first, then the groups
 * named without a number (a base gel, at zero), then by the number in their names
 * ("Day 2" before "Day 14", `seriesNumbers`); groups that tie keep the table's order.
 */
export function trendOrder(groups: readonly string[], control: string | null): string[] {
  const numbers = seriesNumbers(groups);
  const rank = (i: number) => (groups[i] === control ? -Infinity : (numbers[i] ?? -Number.MAX_VALUE));
  return groups
    .map((g, i) => ({ g, i }))
    .sort((a, b) => rank(a.i) - rank(b.i) || a.i - b.i)
    .map(({ g }) => g);
}

/**
 * The conditions in order when they may form a dose or time series (`trendOrder`): three or more, at most
 * one (a base material, or the control) without a number, the rest numbered apart in one kind of unit
 * ("4 h", "1 day"; never "4 h" beside "10 nM"; a clone or batch number is no dose: `quantitiesIn`).
 * Null otherwise. It is a suggestion: the user checks the order.
 */
export function orderedSeries(groups: readonly string[], control: string | null): string[] | null {
  const numbered = seriesQuantities(groups).filter((q): q is Quantity => q !== null);
  const values = numbered.map((q) => q.value);
  const unnumbered = groups.length - numbered.length;
  if (groups.length < trendMinGroups() || unnumbered > 1 || numbered.length < trendMinGroups() - 1 || new Set(values).size < values.length) return null;
  // a bare 0 ("t=0" beside "t=30min") is zero in any unit
  return new Set(numbered.filter((q) => !(q.kind === "plain" && q.value === 0)).map((q) => q.kind)).size <= 1 ? trendOrder(groups, control) : null;
}

/**
 * Each step of an ordered series among `names` (a dose or time course, `orderedSeries`): its place and the number of
 * steps, the control not one. Empty when the names form no series. colors.py `board_colors` steps the same names.
 */
export function seriesSteps(names: readonly string[], control: string | null): Map<string, readonly [number, number]> {
  const steps = (orderedSeries(names, control) ?? []).filter((n) => n !== control);
  return new Map(steps.map((n, i) => [n, [i, steps.length] as const]));
}
