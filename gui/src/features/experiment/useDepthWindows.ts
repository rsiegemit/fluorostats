import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys, useFit } from "@/api/hooks";
import type { StackLayout } from "@/api/client";
import { type Param, ROLE } from "@/api/types";
import type { SettingValues } from "@/components";
import { WINDOWS, deepWindowNotes, stackDepthUm } from "@/lib/aucWindows";
import { pyG } from "@/lib/windows";
import { signalChannel } from "./channelAsk";
import { stackName } from "./model";
import { useHeaders } from "./headers";
import { rememberedZSteps } from "./imagingMemory";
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
  // the manifest leaves `channel` to the run's names: the label follows the channel it resolves (`signalChannel`)
  const at = typeof settings.channel === "number" ? settings.channel : signalChannel(channels?.map((c) => c.name) ?? []);
  const name = channels?.find((c) => c.index === at)?.name.trim();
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
 * A depth experiment's settings with its default AUC windows fitted to its counted stacks by the engine's rule
 * (`api.fit`, as the command line fits them), and `deep`: a sentence per window that reaches past counted stacks, naming
 * them. Windows the user set (`overrides`) are kept as set, never changed behind their back; the sentence says what they
 * cover. Windows Explore carried at the catalog's own (`tuned`, `catalog`: `withoutCarriedWindows`) are not the user's. Any other analysis's settings as they are. Each stack's depth is read from its header (its metadata for a format
 * read only with its pixels), only for a depth run; the windows stay the catalog's until every counted stack's depth is
 * known and the fit is back (`pending`: Run waits). A fit that failed even asked again is `fitError` (why, and what to do) and holds
 * Run, `refit` asking again: never the catalog's windows on stacks they were not fitted to. `fittedTo`: the shallowest stack's depth when the fit changed the
 * windows, which the run's record keeps for its Methods; null when it changed nothing. `reference`: each stack's depth of
 * its last slice the profile is normalised to, by the run's own surface slices.
 */
export function useDepthWindows(settings: SettingValues, draft: Draft, depth: boolean, overrides: SettingValues | undefined, tuned: SettingValues | null = null, catalog: unknown = undefined): { settings: SettingValues; deep: string[]; shallow: ShallowStacks[]; fittedTo: number | null; reference: number[]; pending: boolean; fitError: string | null; refit: () => void } {
  const stacks = depth ? draft.conditions.flatMap((c) => c.stacks.filter((st) => st.role === ROLE.primary).map((st) => ({ id: st.id, path: st.path, name: inCondition(stackName(st), c.name) }))) : [];
  // each stack's depth from its header (seconds for hundreds); a format read only with its pixels from its metadata
  const headers = useHeaders(stacks.map((s) => s.path));
  const byPixels = stacks.filter((s) => headers.get(s.path)?.state === "unknown");
  const metas = useQueries({ queries: byPixels.map((s) => ({ queryKey: keys.meta(s.path), queryFn: () => api.meta(s.path), staleTime: Infinity })) });
  // each stack's shape and voxel size: undefined while unknown, null for a stack that cannot be read
  // a z-step given for the run (typed, the answer to Run's question, or that answer remembered for the file) is the one a
  // stack without its own is measured at: the windows are fitted to that depth, never to 1 µm per slice (r40 synthetic
  // F2b: 0–5 µm offered at 2.5 µm per slice)
  const remembered = rememberedZSteps();
  const withZ = (path: string, layout: StackLayout, missing: readonly string[] | undefined): StackLayout => {
    const z = Number(settings.z_step_um) || remembered.get(path) || 0;
    return z > 0 && missing?.includes("z") ? { ...layout, voxel_size_um: [z, layout.voxel_size_um[1], layout.voxel_size_um[2]] } : layout;
  };
  const sizeOf = (path: string): StackLayout | null | undefined => {
    const h = headers.get(path);
    if (h?.state === "read" && h.imaging) return withZ(path, { shape: h.imaging.shape, voxel_size_um: h.imaging.voxel_um }, h.imaging.missing_axes);
    if (h?.state !== "unknown") return h ? null : undefined;
    const m = metas[byPixels.findIndex((s) => s.path === path)];
    return m?.data ? withZ(path, { shape: m.data.shape, voxel_size_um: m.data.voxel_size_um }, m.data.missing_axes) : m?.isError ? null : undefined;
  };
  const sizes = stacks.map((s) => sizeOf(s.path));
  const known = stacks.map((s, i) => ({ name: s.name, depthUm: sizes[i] ? stackDepthUm(sizes[i]) : sizes[i] }));
  const settled = stacks.length > 0 && known.every((d) => d.depthUm !== undefined);
  const depths = settled ? known.flatMap((d, i) => (typeof d.depthUm === "number" ? [{ name: d.name, depthUm: d.depthUm, zStepUm: sizes[i]!.voxel_size_um[0] }] : [])) : [];
  const shallowest = depths.length ? Math.min(...depths.map((d) => d.depthUm)) : null;
  const layouts = settled ? sizes.filter((m): m is StackLayout => !!m) : [];
  const given = setKeys(withoutCarriedWindows(overrides, tuned, catalog));
  const fit = useFit(settings, layouts.length ? layouts : null, given);
  const fittedWindows = fit.data?.values[WINDOWS];
  const fitted = useMemo(() => (fittedWindows === undefined || JSON.stringify(fittedWindows) === JSON.stringify(settings[WINDOWS]) ? settings : { ...settings, [WINDOWS]: fittedWindows }), [settings, fittedWindows]);
  // an answer that left windows nobody set reaching past a stack with a depth was no fit (r38 app-real N1: a 200 with the
  // catalog's windows): Run waits, and Fit again asks once more
  const reach = Math.max(0, ...(Array.isArray(settings[WINDOWS]) ? settings[WINDOWS] : []).flatMap((w: unknown) => (Array.isArray(w) && typeof w[1] === "number" ? [w[1]] : [])));
  const unfitted = fit.data !== undefined && fitted === settings && !given.includes(WINDOWS) && depths.some((d) => d.depthUm > 0 && d.depthUm < reach);
  // recorded only when the fit changed the windows: windows already within every stack were not fitted
  const fittedTo = fitted === settings ? null : shallowest;
  const deep = deepWindowNotes(fitted, depths);
  const depthById = settled ? stacks.map((s, i) => ({ id: s.id, depthUm: known[i]!.depthUm })) : [];
  const asking = layouts.length > 0 && !fit.data && !fit.isError;
  const fitError = fit.isError ? fitFailure("depth windows", fit.error) : unfitted ? fitFailure("depth windows", new Error("the engine answered without fitting them")) : null;
  return { settings: fitted, deep, shallow: shallowStacks(fitted, depthById, deep), fittedTo, reference: fit.data?.reference_um ?? [], pending: stacks.length > 0 && (!settled || asking), fitError, refit: () => void fit.refetch() };
}

/** What a fit that failed even asked again says (`what`: the settings it fits): Run waits rather than use ones that do not suit the stacks. */
export const fitFailure = (what: string, error: Error): string => `The ${what} could not be fitted to the stacks (${error.message}), so Run waits rather than use ${what} that do not suit them. Fit again to run.`;

/**
 * The overrides without the windows Explore carried at the catalog's own (`tuned`: what Explore carried; `catalog`: the
 * analysis's default windows): its fit changed nothing (it failed, or found nothing to change), so they are nobody's
 * choice and the experiment fits them, or holds Run until it has (r39 app-real N1). Windows a fit changed in Explore, or
 * the user typed, differ from the catalog's and stay as set.
 */
export function withoutCarriedWindows(overrides: SettingValues | undefined, tuned: SettingValues | null, catalog: unknown): SettingValues | undefined {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (!overrides || !(WINDOWS in overrides) || !tuned || !same(overrides[WINDOWS], tuned[WINDOWS]) || !same(overrides[WINDOWS], catalog)) return overrides;
  return Object.fromEntries(Object.entries(overrides).filter(([name]) => name !== WINDOWS));
}

/** The settings the user set (`overrides`): the engine keeps them as set. */
export const setKeys = (overrides: SettingValues | undefined): string[] => Object.keys(overrides ?? {}).filter((k) => overrides![k] !== undefined);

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
