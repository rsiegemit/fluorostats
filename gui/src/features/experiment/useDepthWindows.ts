import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import { type Param, ROLE } from "@/api/types";
import type { SettingValues } from "@/components";
import { deepWindowNotes, stackDepthUm, windowsSet, withDepthWindows } from "@/lib/aucWindows";
import { type Draft, stackName } from "./model";
import { useHeaders } from "./headers";
import { inCondition } from "./naming";
import { informativeNames } from "./useChannelCheck";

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
export function useDepthWindows(settings: SettingValues, draft: Draft, depth: boolean, overrides: SettingValues | undefined): { settings: SettingValues; deep: string[]; fittedTo: number | null; pending: boolean } {
  const stacks = depth ? draft.conditions.flatMap((c) => c.stacks.filter((st) => st.role === ROLE.primary).map((st) => ({ path: st.path, name: inCondition(stackName(st), c.name) }))) : [];
  // each stack's depth from its header (seconds for hundreds); a format read only with its pixels from its metadata
  const headers = useHeaders(stacks.map((s) => s.path));
  const byPixels = stacks.filter((s) => headers.get(s.path)?.state === "unknown");
  const metas = useQueries({ queries: byPixels.map((s) => ({ queryKey: keys.meta(s.path), queryFn: () => api.meta(s.path), staleTime: Infinity })) });
  // undefined while unknown, null for a stack that cannot be read
  const depthOf = (path: string): number | null | undefined => {
    const h = headers.get(path);
    if (h?.state === "read" && h.imaging) return stackDepthUm({ shape: h.imaging.shape, voxel_size_um: h.imaging.voxel_um });
    if (h?.state !== "unknown") return h ? null : undefined;
    const m = metas[byPixels.findIndex((s) => s.path === path)];
    return m?.data ? stackDepthUm(m.data) : m?.isError ? null : undefined;
  };
  const known = stacks.map((s) => ({ name: s.name, depthUm: depthOf(s.path) }));
  const settled = stacks.length > 0 && known.every((d) => d.depthUm !== undefined);
  const depths = settled ? known.flatMap((d) => (typeof d.depthUm === "number" ? [{ name: d.name, depthUm: d.depthUm }] : [])) : [];
  const shallowest = depths.length ? Math.min(...depths.map((d) => d.depthUm)) : null;
  const fitTo = shallowest === null || windowsSet(overrides) ? null : shallowest;
  const fitted = useMemo(() => (fitTo === null ? settings : withDepthWindows(settings, fitTo)), [settings, fitTo]);
  // recorded only when the fit changed the windows: windows already within every stack were not fitted
  const fittedTo = fitted === settings ? null : fitTo;
  return { settings: fitted, deep: deepWindowNotes(fitted, depths), fittedTo, pending: stacks.length > 0 && !settled };
}
