// How a run's conditions are named in words: the results list (its gist) and the cards (their sentences)
// call each one alike, without the start they all share. Charts, tables, exports, Methods and the Record
// keep every name whole.

import { withoutSharedPrefix } from "@/lib/distinctNames";
import type { Contrast, StripGroup } from "../summaryModel";

/**
 * `names` as the results list says them (r9 I3): without the start they all share ("_stain_14D › Soft", "_stain_14D › Stiff"
 * → "Soft", "Stiff"), unless that leaves a name with no letter in it ("Day 1", "Day 5" → "1", "5": other names than the
 * charts'). Index for index with `names`; the whole of them when nothing would be left of one, or when there is one.
 */
export function listNames(names: readonly string[]): string[] {
  const cut = withoutSharedPrefix(names);
  return cut.every((n) => /\p{L}/u.test(n)) ? cut : [...names];
}

/**
 * Each condition of `groups` as `listNames` says it; a name that is none of theirs (a pair's, the control's) as it is.
 * Tests and the control are matched to the groups by name, so names that `listNames` would leave alike (two that
 * differ only by a separator) stay whole.
 */
export function conditionNamer(groups: readonly Pick<StripGroup, "name">[]): (name: string) => string {
  const full = groups.map((g) => g.name);
  const cut = listNames(full);
  const apart = new Set(cut).size === cut.length;
  const named = new Map(full.map((n, i) => [n, apart ? cut[i]! : n]));
  return (name) => named.get(name) ?? name;
}

/**
 * A card's groups, tests and control with every condition named as the results list names it, for the sentences the
 * card writes; `as` names any one of them. What is passed in is left as it is.
 */
export function listedAs<G extends Pick<StripGroup, "name">>(groups: readonly G[], tests: readonly Contrast[] = [], control: string | null = null) {
  const as = conditionNamer(groups);
  return {
    as,
    groups: groups.map((g) => ({ ...g, name: as(g.name) })),
    tests: tests.map((t) => ({ ...t, a: as(t.a), b: as(t.b) })),
    control: control === null ? null : as(control),
  };
}
