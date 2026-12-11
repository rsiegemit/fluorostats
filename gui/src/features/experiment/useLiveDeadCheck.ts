import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import type { Draft } from "./model";
import { type LiveDeadSettings, liveDeadProblems, sameChannelProblem, stainProblem } from "./liveDead";
import type { MappedProblem } from "./problems";

const NONE = { problems: [] as MappedProblem[], setting: null as string | null };

/**
 * Live/Dead's channel checks before the run (`liveDead.ts`), from the metadata of `draft`'s stacks the
 * server has read (their thumbnails drawn: never asked of a file it cannot read): a stack without the
 * channels counted, pinned to its condition, and one channel chosen for both, for the settings.
 */
export function useLiveDeadCheck(draft: Draft, settings: LiveDeadSettings, on: boolean) {
  const paths = on ? [...new Set(draft.conditions.flatMap((c) => c.stacks.map((st) => st.path)))] : [];
  const metas = useQueries({ queries: paths.map((p) => ({ queryKey: keys.meta(p), queryFn: () => api.meta(p), staleTime: Infinity })) });
  if (!on) return NONE;
  const read = paths.flatMap((p, i) => (metas[i]?.data ? [[p, metas[i].data] as const] : []));
  const names = read[0]?.[1].channels.map((ch) => ch.name) ?? [];
  return {
    problems: liveDeadProblems(draft, new Map(read.map(([p, m]) => [p, m.shape[0]])), settings),
    setting: sameChannelProblem(settings, names) ?? stainProblem(settings, read.map(([, m]) => m.channels.map((ch) => ch.name))),
  };
}
