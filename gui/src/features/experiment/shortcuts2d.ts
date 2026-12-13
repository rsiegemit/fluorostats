// An experiment of z-stacks compares its 2D shortcuts with 3D by default (the methods paper's Fig 4a), where the
// analysis offers the comparison: a single plane has no shortcut to compare, so only stacks of several slices turn it on.

import type { Imaging, Param } from "@/api/types";
import type { SettingValues } from "@/components";

/** The setting that also reads each stack from its middle slice, its brightest slice and the mean of its slices. */
export const SHORTCUTS_2D = "shortcuts_2d";

/** Explore's settings as a tune carries them to Experiment: the 2D shortcuts only when switched on, never left off, which a
    single stack never needs: the experiment's stacks decide it (`withShortcuts`) (r14 paper L4). */
export function carriedShortcuts(values: SettingValues): SettingValues {
  const { [SHORTCUTS_2D]: shortcuts, ...rest } = values;
  return shortcuts === true ? { ...rest, [SHORTCUTS_2D]: true } : rest;
}

/** `settings` with the 2D shortcuts compared when the analysis offers it, the user has not set it (`overrides`), and every
    one of `paths` is known (`imaging`) to have more than one slice; else `settings` as they are. */
export function withShortcuts(settings: SettingValues, params: readonly Param[], overrides: SettingValues | undefined, paths: readonly string[], imaging: ReadonlyMap<string, Imaging>): SettingValues {
  if (!params.some((p) => p.name === SHORTCUTS_2D) || overrides?.[SHORTCUTS_2D] !== undefined || settings[SHORTCUTS_2D] === true) return settings;
  const deep = paths.length > 0 && paths.every((p) => (imaging.get(p)?.shape[1] ?? 0) > 1);
  return deep ? { ...settings, [SHORTCUTS_2D]: true } : settings;
}
