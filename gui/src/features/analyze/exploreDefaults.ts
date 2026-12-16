// Explore's settings for the open stack, set as Experiment sets them for its stacks: one default and one count of the
// settings on the same stack in both tabs (r15 desktop L13).

import { useMemo } from "react";
import { useFit } from "@/api/hooks";
import type { Analysis, Param, StackMeta } from "@/api/types";
import { defaultValues, type GivenValues, type SettingValues } from "@/components";
import { offeredSettings } from "@/features/experiment/offeredSettings";
import { SHORTCUTS_2D, carriedShortcuts } from "@/features/experiment/shortcuts2d";
import { withSignalLabel } from "@/features/experiment/useDepthWindows";
import { useFolderDepth } from "./useFolderDepth";

const SIGNAL_LABEL = "signal_label";

/** The settings Explore offers for the open stack: Experiment's (`offeredSettings`), the time-lapse setting only for a time-lapse. */
export const exploreParams = (analysis: Analysis, meta: StackMeta | undefined): Param[] =>
  offeredSettings(analysis.params, { conditions: false, timeLapse: (meta?.time_points ?? 1) > 1 });

/** `settings` with the 2D shortcuts compared on a stack of several slices, as Experiment compares them on such stacks (`withShortcuts`). */
const withStackShortcuts = (settings: SettingValues, analysis: Analysis, meta: StackMeta | undefined): SettingValues =>
  analysis.params.some((p) => p.name === SHORTCUTS_2D) && (meta?.shape[1] ?? 0) > 1 ? { ...settings, [SHORTCUTS_2D]: true } : settings;

/** The dye's name on a depth analysis's figures from the measured channel's name, as Experiment names it (`withSignalLabel`). */
const withStackLabel = (settings: SettingValues, analysis: Analysis, meta: StackMeta | undefined): SettingValues =>
  analysis.fits_windows ? withSignalLabel(settings, meta?.channels, undefined, analysis.params.find((p) => p.name === SIGNAL_LABEL)?.default) : settings;

/** The analysis's default settings for the open stack: `fitted`, the analysis's defaults fitted to the stack by the
    engine (`useFittedDefaults`; the analysis's own while that is unknown, null), the dye named from its channel and
    the 2D shortcuts compared on a z-stack, as Experiment sets them. */
export const stackDefaults = (analysis: Analysis, meta: StackMeta | undefined, fitted: SettingValues | null): SettingValues =>
  withStackShortcuts(withStackLabel(fitted ?? defaultValues(analysis.params), analysis, meta), analysis, meta);

/**
 * The analysis's defaults fitted by the engine's rule (`api.fit`, as Experiment and the command line fit them) to the open
 * stack and, for an analysis with depth windows (`windowed`), the shallowest stack of its folder (`folderDepth`,
 * `useFolderDepth`): AUC windows within it and past each one's normalisation reference, structure sizes to the stack's
 * pixels and field. `fitted` null while asked (`settled` false) and for an analysis that fits nothing.
 */
export function useFittedDefaults(analysis: Analysis, meta: StackMeta | undefined, stackPath: string, windowed: boolean): { folderDepth: ReturnType<typeof useFolderDepth>; fitted: SettingValues | null; settled: boolean } {
  const folderDepth = useFolderDepth(stackPath, windowed);
  const raw = useMemo(() => defaultValues(analysis.params), [analysis.params]);
  const fits = !!(analysis.fits_windows || analysis.fits_field_scale);
  const { shallowest } = folderDepth;
  const stacks = fits && meta && folderDepth.settled ? [{ shape: meta.shape, voxel_size_um: meta.voxel_size_um }, ...(shallowest ? [shallowest] : [])] : null;
  const fit = useFit(raw, stacks, []);
  return { folderDepth, fitted: (fit.data?.values as SettingValues | undefined) ?? null, settled: stacks === null || !!fit.data || fit.isError };
}

/** What the stack set, for the form's "Set from …": the stack, the dye's name from the channel's name and the shortcuts
    from the stack's slices as Experiment says them, and the windows from `windowsFrom` when given. */
export function exploreGiven(analysis: Analysis, meta: StackMeta | undefined, fitted: SettingValues | null, windowsFrom: string | null = null, windows = "auc_windows_um"): GivenValues {
  const values = stackDefaults(analysis, meta, fitted);
  const fromEach = {
    ...(windowsFrom !== null && { [windows]: windowsFrom }),
    ...(values[SIGNAL_LABEL] !== undefined && values[SIGNAL_LABEL] !== analysis.params.find((p) => p.name === SIGNAL_LABEL)?.default && { [SIGNAL_LABEL]: "the channel's name" }),
    ...(values[SHORTCUTS_2D] === true && { [SHORTCUTS_2D]: "the stack's slices" }),
  };
  return { values, from: "the stack", ...(Object.keys(fromEach).length && { fromEach }) };
}

/** Explore's settings as a tune carries them to Experiment: what the experiment's stacks decide there (the dye's name,
    the 2D shortcuts) only when the person set it away from this stack's own (`own`), and the shortcuts only switched on. */
export function carriedSettings(values: SettingValues, own: SettingValues): SettingValues {
  const label = JSON.stringify(values[SIGNAL_LABEL]) === JSON.stringify(own[SIGNAL_LABEL]);
  const shortcuts = values[SHORTCUTS_2D] === own[SHORTCUTS_2D];
  const { [SIGNAL_LABEL]: name, [SHORTCUTS_2D]: compared, ...rest } = values;
  return carriedShortcuts({ ...rest, ...(!label && name !== undefined && { [SIGNAL_LABEL]: name }), ...(!shortcuts && compared !== undefined && { [SHORTCUTS_2D]: compared }) });
}
