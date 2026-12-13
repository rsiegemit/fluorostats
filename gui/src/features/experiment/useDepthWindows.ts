import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import { type Param, ROLE, type StackMeta } from "@/api/types";
import type { SettingValues } from "@/components";
import { deepWindowNotes, referenceDepthUm, stackDepthUm, windowsSet, withDepthWindows } from "@/lib/aucWindows";
import { pyG } from "@/lib/windows";
import { stackName } from "./model";
import { useHeaders } from "./headers";
import { inCondition } from "./naming";
import { informativeNames } from "./useChannelCheck";
import type { Draft } from "./draft";

/**
 * A depth experiment's settings with the dye named on its figures by the measured channel's name ("Alexa Fluor 488"
 * rather than the analysis's default "Signal"), unless the user named it (an override other than `defaultLabel`) or
 * the channel's name says nothing ("Ch1", "Channel 0").
 */
export function withSignalLabel(settings: SettingValues, channels: readonly { index: number; name: string }[] | undefined, overrides: SettingValues | undefined, defaultLabel: unknown): SettingValues {
  const named = overrides?.signal_label !== undefined && overrides.signal_label !== defaultLabel;
  if (named || !("signal_label" in settings)) return settings;
  const name = channels?.find((c) => c.index === (typeof settings.channel === "number" ? settings.channel : 0))?.name.trim();
  return name && informativeNames([name]) ? { ...settings, signal_label: name } : settings;
}

/** `withSignalLabel` for a depth run (`depth`), the label's default from the analysis's settings (`params`); any other run's settings as they are. */
export function useSignalLabel(depth: boolean, settings: SettingValues, channels: readonly { index: number; name: string }[] | undefined, overrides: SettingValues | undefined, params: readonly Param[]): SettingValues {
  return useMemo(
    () => (depth ? withSignalLabel(settings, channels, overrides, params.find((p) => p.name === "signal_label")?.default) : settings),
    [depth, settings, channels, overrides, params],
  );
}

/**
 * A depth experiment's settings with its default AUC windows fitted to its shallowest counted stack
 * (`withDepthWindows`), and `deep`: a sentence per window that reaches past counted stacks, naming them. Windows the
 * user set (`overrides`) are kept as set, never changed behind their back; the sentence says what they cover. Any other
 * analysis's settings as they are. Each stack's depth is read from its header (its metadata for a format read only with
 * its pixels), only for a depth run; the windows stay the catalog's until every counted stack's depth is known
 * (`pending`: Run waits). `fittedTo`: the depth the windows were fitted to, which the run's record keeps for its Methods; null when the
 * fit changed nothing (the windows already lie within every counted stack).
 */
export function useDepthWindows(settings: SettingValues, draft: Draft, depth: boolean, overrides: SettingValues | undefined): { settings: SettingValues; deep: string[]; shallow: ShallowStacks[]; fittedTo: number | null; pending: boolean } {
  const stacks = depth ? draft.conditions.flatMap((c) => c.stacks.filter((st) => st.role === ROLE.primary).map((st) => ({ id: st.id, path: st.path, name: inCondition(stackName(st), c.name) }))) : [];
  // each stack's depth from its header (seconds for hundreds); a format read only with its pixels from its metadata
  const headers = useHeaders(stacks.map((s) => s.path));
  const byPixels = stacks.filter((s) => headers.get(s.path)?.state === "unknown");
  const metas = useQueries({ queries: byPixels.map((s) => ({ queryKey: keys.meta(s.path), queryFn: () => api.meta(s.path), staleTime: Infinity })) });
  // each stack's shape and voxel size: undefined while unknown, null for a stack that cannot be read
  const sizeOf = (path: string): Pick<StackMeta, "shape" | "voxel_size_um"> | null | undefined => {
    const h = headers.get(path);
    if (h?.state === "read" && h.imaging) return { shape: h.imaging.shape, voxel_size_um: h.imaging.voxel_um };
    if (h?.state !== "unknown") return h ? null : undefined;
    const m = metas[byPixels.findIndex((s) => s.path === path)];
    return m?.data ? m.data : m?.isError ? null : undefined;
  };
  const sizes = stacks.map((s) => sizeOf(s.path));
  const known = stacks.map((s, i) => ({ name: s.name, depthUm: sizes[i] ? stackDepthUm(sizes[i]) : sizes[i] }));
  const settled = stacks.length > 0 && known.every((d) => d.depthUm !== undefined);
  const depths = settled ? known.flatMap((d, i) => (typeof d.depthUm === "number" ? [{ name: d.name, depthUm: d.depthUm, zStepUm: sizes[i]!.voxel_size_um[0] }] : [])) : [];
  const shallowest = depths.length ? Math.min(...depths.map((d) => d.depthUm)) : null;
  // a fitted window ends below every stack's normalisation reference, else it reads the reference itself
  const reference = settled ? Math.max(0, ...sizes.flatMap((m) => (m ? [referenceDepthUm(m)] : []))) : 0;
  const fitTo = shallowest === null || windowsSet(overrides) ? null : shallowest;
  const fitted = useMemo(() => (fitTo === null ? settings : withDepthWindows(settings, fitTo, reference)), [settings, fitTo, reference]);
  // recorded only when the fit changed the windows: windows already within every stack were not fitted
  const fittedTo = fitted === settings ? null : fitTo;
  const deep = deepWindowNotes(fitted, depths);
  const depthById = settled ? stacks.map((s, i) => ({ id: s.id, depthUm: known[i]!.depthUm })) : [];
  return { settings: fitted, deep, shallow: shallowStacks(fitted, depthById, deep), fittedTo, pending: stacks.length > 0 && !settled };
}

/** Stacks a window reaches past: the window ("0–200"), its note (`deepWindowNotes`) and the stacks by id. */
export interface ShallowStacks {
  window: string;
  ids: string[];
  text: string;
}

/** Each fixed window in `values` that reaches past stacks of known depth, with those stacks (one click leaves them
    out), deepest window first; `notes` are `deepWindowNotes`, one per such window in the windows' order. */
function shallowStacks(values: SettingValues, stacks: readonly { id: string; depthUm: number | null | undefined }[], notes: readonly string[]): ShallowStacks[] {
  const windows = Array.isArray(values.auc_windows_um) ? values.auc_windows_um : [];
  const reached = windows.flatMap((w) => {
    if (!Array.isArray(w) || typeof w[0] !== "number" || typeof w[1] !== "number") return [];
    const ids = stacks.filter((s) => typeof s.depthUm === "number" && s.depthUm < w[1]).map((s) => s.id);
    return ids.length ? [{ window: `${pyG(w[0])}–${pyG(w[1])}`, end: w[1], ids }] : [];
  });
  return reached.map((r, i) => ({ window: r.window, ids: r.ids, text: notes[i] ?? "", end: r.end })).sort((a, b) => b.end - a.end).map(({ window, ids, text }) => ({ window, ids, text }));
}

/** Why a stack left out from a window's note was, for the run's record. */
export const shallowWhy = (window: string) => `shallower than the ${window} µm window`;
