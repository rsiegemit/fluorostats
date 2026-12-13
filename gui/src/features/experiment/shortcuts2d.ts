// An experiment of z-stacks compares its 2D shortcuts with 3D by default (the methods paper's Fig 4a), where the
// analysis offers the comparison: a single plane has no shortcut to compare, so only stacks of several slices turn it on.

import { useMemo } from "react";
import type { Analysis, Imaging, Param } from "@/api/types";
import { sampleNoun } from "@/lib/sampleNoun";
import type { SettingValues } from "@/components";

/** The setting that also reads each stack from its middle slice, its brightest slice and the mean of its slices. */
export const SHORTCUTS_2D = "shortcuts_2d";

/** Explore's settings as a tune carries them to Experiment: the 2D shortcuts only when switched on, never left off, which a
    single stack never needs: the experiment's stacks decide it (`withShortcuts`) (r14 paper L4). */
export function carriedShortcuts(values: SettingValues): SettingValues {
  const { [SHORTCUTS_2D]: shortcuts, ...rest } = values;
  return shortcuts === true ? { ...rest, [SHORTCUTS_2D]: true } : rest;
}

/** Why the 2D shortcuts cannot be compared with 3D: every one of `paths` is known (`imaging`) to be a single plane, which
    has no 3D reading to flatten (r14 walk-3 R14-4); null where the analysis has no such setting or a stack has depth. */
export function shortcutsUnavailable(params: readonly Param[], paths: readonly string[], imaging: ReadonlyMap<string, Imaging>): string | null {
  if (!params.some((p) => p.name === SHORTCUTS_2D)) return null;
  const flat = paths.length > 0 && paths.every((p) => imaging.get(p)?.shape[1] === 1);
  return flat ? "Needs z-stacks: every image here is a single plane." : null;
}

/** What the experiment's samples are called: "image" for an analysis of 2D images, or when every one of `paths` is known
    (`imaging`) to be a single plane; else "stack" (r15 Live/Dead R15-6). */
export function samplesNoun(analysis: Pick<Analysis, "planes"> | null | undefined, paths: readonly string[], imaging: ReadonlyMap<string, Imaging>): "image" | "stack" {
  return sampleNoun(analysis) === "image" || (paths.length > 0 && paths.every((p) => imaging.get(p)?.shape[1] === 1)) ? "image" : "stack";
}

/** `settings` with the 2D shortcuts off where they cannot be compared (`shortcutsUnavailable`), whatever was chosen; else
    as `withShortcuts` gives them. */
export function shortcutSettings(settings: SettingValues, params: readonly Param[], overrides: SettingValues | undefined, paths: readonly string[], imaging: ReadonlyMap<string, Imaging>): SettingValues {
  return shortcutsUnavailable(params, paths, imaging) ? { ...settings, [SHORTCUTS_2D]: false } : withShortcuts(settings, params, overrides, paths, imaging);
}

/** The settings as `shortcutSettings` gives them, and the shortcuts setting's reason by name where it cannot apply. */
export function useShortcutSettings(settings: SettingValues, params: readonly Param[], overrides: SettingValues | undefined, paths: readonly string[], imaging: ReadonlyMap<string, Imaging>): { settings: SettingValues; unavailable: Record<string, string> } {
  const shown = useMemo(() => shortcutSettings(settings, params, overrides, paths, imaging), [settings, params, overrides, paths.join("\n"), imaging]); // eslint-disable-line react-hooks/exhaustive-deps
  const why = shortcutsUnavailable(params, paths, imaging);
  return { settings: shown, unavailable: why ? { [SHORTCUTS_2D]: why } : {} };
}

/** `settings` with the 2D shortcuts compared when the analysis offers it, the user has not set it (`overrides`), and every
    one of `paths` is known (`imaging`) to have more than one slice; else `settings` as they are. */
export function withShortcuts(settings: SettingValues, params: readonly Param[], overrides: SettingValues | undefined, paths: readonly string[], imaging: ReadonlyMap<string, Imaging>): SettingValues {
  if (!params.some((p) => p.name === SHORTCUTS_2D) || overrides?.[SHORTCUTS_2D] !== undefined || settings[SHORTCUTS_2D] === true) return settings;
  const deep = paths.length > 0 && paths.every((p) => (imaging.get(p)?.shape[1] ?? 0) > 1);
  return deep ? { ...settings, [SHORTCUTS_2D]: true } : settings;
}
