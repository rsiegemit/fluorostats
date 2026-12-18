// Where the advanced settings of an analysis sit: the rule in settingGroups.ts' header, as a function.

import { groupedSettings, SETTING_GROUPS, type SettingGroup } from "./settingGroups";
import { pairOf } from "./unitPairs";

/** The fewest rows a group has to be drawn under a header. */
export const FOLD_AT_LEAST = 3;

/** How many rows `params` are in a form: a size in two units (`UnitRow`) is one. */
export function rowCount(params: readonly { name: string }[]): number {
  const present = new Set(params.map((p) => p.name));
  return params.filter((p) => {
    const pair = pairOf(p.name, present);
    return !pair || p.name === pair.px;
  }).length;
}

/** `advanced` (all of an analysis's advanced settings, whatever their `needs`) laid out by that rule: a group of `FOLD_AT_LEAST` rows or
    more as a `fold` under a header, a smaller one as flat rows. The flat rows come first, in their groups' order, then the folds in
    theirs, so every row after the first header belongs to a header and none reads as a member of a collapsed group above it. A
    setting no group names goes last, under "More settings". */
export function settingLayout<P extends { name: string }>(advanced: readonly P[], groups: readonly SettingGroup[] = SETTING_GROUPS): { id: string; label: string; params: P[]; fold: boolean }[] {
  const layout = groupedSettings(advanced, groups).map((g) => ({ ...g, fold: rowCount(g.params) >= FOLD_AT_LEAST }));
  return [...layout.filter((g) => !g.fold), ...layout.filter((g) => g.fold)];
}
