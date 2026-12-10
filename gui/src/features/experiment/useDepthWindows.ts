import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import type { SettingValues } from "@/components";
import { stackDepthUm, withDepthWindows } from "@/lib/aucWindows";
import type { Draft } from "./model";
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

/**
 * A depth experiment's settings with its AUC windows fitted to its shallowest counted stack (`withDepthWindows`),
 * whoever set them: a window deeper than a stack is never offered or tested as its own measure (it would repeat a
 * shallower one under another name). Any other analysis's settings as they are. The stacks' metadata is asked for
 * only for a depth run, and the windows stay the catalog's until every counted stack has been read.
 */
export function useDepthWindows(settings: SettingValues, draft: Draft, depth: boolean): SettingValues {
  const paths = depth ? [...new Set(draft.conditions.flatMap((c) => c.stacks.filter((st) => st.role === "primary").map((st) => st.path)))] : [];
  const metas = useQueries({ queries: paths.map((p) => ({ queryKey: keys.meta(p), queryFn: () => api.meta(p), staleTime: Infinity })) });
  const settled = paths.length > 0 && metas.every((m) => m.data || m.isError);
  const depths = settled ? metas.flatMap((m) => (m.data ? [stackDepthUm(m.data)] : [])) : [];
  const shallowest = depths.length ? Math.min(...depths) : null;
  return useMemo(() => (shallowest === null ? settings : withDepthWindows(settings, shallowest)), [settings, shallowest]);
}
