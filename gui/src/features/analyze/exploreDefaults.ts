// Explore's settings for the open stack, set as Experiment sets them for its stacks: one default and one count of the
// settings on the same stack in both tabs (r15 desktop L13).

import type { Analysis, Param, StackMeta } from "@/api/types";
import { defaultValues, type GivenValues, type SettingValues } from "@/components";
import { referenceDepthUm, stackDepthUm, withDepthWindows } from "@/lib/aucWindows";
import { fieldOf, withFieldScale } from "@/lib/domainScale";
import { offeredSettings } from "@/features/experiment/offeredSettings";
import { SHORTCUTS_2D, carriedShortcuts } from "@/features/experiment/shortcuts2d";
import { withSignalLabel } from "@/features/experiment/useDepthWindows";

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

/** The analysis's default settings for the open stack: a depth preview's AUC windows fit the shallowest stack of its
    folder (`depthUm`; the open stack's own depth until that is known, `withDepthWindows`), each past the stack's
    normalisation reference (`referenceDepthUm`), structure sizes its pixels and field (`withFieldScale`), the dye named
    from its channel and the 2D shortcuts compared on a z-stack, as Experiment sets them. */
export const stackDefaults = (analysis: Analysis, meta: StackMeta | undefined, depthUm: number | null): SettingValues =>
  withStackShortcuts(
    withStackLabel(withFieldScale(withDepthWindows(defaultValues(analysis.params), depthUm ?? (meta ? stackDepthUm(meta) : null), meta ? referenceDepthUm(meta) : 0), meta ? fieldOf(meta) : null), analysis, meta),
    analysis,
    meta,
  );

/** What the stack set, for the form's "Set from …": the stack, the dye's name from the channel's name and the shortcuts
    from the stack's slices as Experiment says them, and the windows from `windowsFrom` when given. */
export function exploreGiven(analysis: Analysis, meta: StackMeta | undefined, depthUm: number | null, windowsFrom: string | null = null, windows = "auc_windows_um"): GivenValues {
  const values = stackDefaults(analysis, meta, depthUm);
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
