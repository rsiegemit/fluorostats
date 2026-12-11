import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import { type Param, ROLE } from "@/api/types";
import type { SettingValues } from "@/components";
import { deepWindowNotes, stackDepthUm, windowsSet, withDepthWindows } from "@/lib/aucWindows";
import { type Draft, stackName } from "./model";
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
 * analysis's settings as they are. The stacks' metadata is asked for only for a depth run, and the windows stay the
 * catalog's until every counted stack has been read.
 */
export function useDepthWindows(settings: SettingValues, draft: Draft, depth: boolean, overrides: SettingValues | undefined): { settings: SettingValues; deep: string[] } {
  const stacks = depth ? draft.conditions.flatMap((c) => c.stacks.filter((st) => st.role === ROLE.primary).map((st) => ({ path: st.path, name: inCondition(stackName(st), c.name) }))) : [];
  const metas = useQueries({ queries: stacks.map((s) => ({ queryKey: keys.meta(s.path), queryFn: () => api.meta(s.path), staleTime: Infinity })) });
  const settled = stacks.length > 0 && metas.every((m) => m.data || m.isError);
  const depths = settled ? stacks.flatMap((s, i) => (metas[i]?.data ? [{ name: s.name, depthUm: stackDepthUm(metas[i].data) }] : [])) : [];
  const shallowest = depths.length ? Math.min(...depths.map((d) => d.depthUm)) : null;
  const fitted = useMemo(() => (shallowest === null || windowsSet(overrides) ? settings : withDepthWindows(settings, shallowest)), [settings, shallowest, overrides]);
  return { settings: fitted, deep: deepWindowNotes(fitted, depths) };
}
