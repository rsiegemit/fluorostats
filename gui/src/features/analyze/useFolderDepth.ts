import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys, useFiles } from "@/api/hooks";
import { stackDepthUm } from "@/lib/aucWindows";
import { dirname } from "@/lib/format";
import { isBlankName } from "@/lib/names";
import { countsAsStack } from "@/lib/stacks";

/**
 * For a depth preview (`active`), how deep the shallowest sample stack in the open stack's folder reaches (µm; the open
 * stack always counts, no-dye stacks never do), so Explore's AUC windows fit every stack of the folder, as Experiment's
 * fit every stack it runs on. `settled` is false while the listing or a stack's metadata is being read; a stack that
 * cannot be read is left out. Nothing is read when not `active`.
 */
export function useFolderDepth(stackPath: string, active: boolean): { depthUm: number | null; settled: boolean } {
  const files = useFiles(active ? dirname(stackPath) : null);
  const listed = (files.data?.entries ?? []).filter((e) => countsAsStack(e) && !isBlankName(e.path)).map((e) => e.path);
  const paths = active ? [stackPath, ...listed.filter((p) => p !== stackPath)] : [];
  const metas = useQueries({ queries: paths.map((p) => ({ queryKey: keys.meta(p), queryFn: () => api.meta(p), staleTime: Infinity })) });
  const settled = !active || ((files.isSuccess || files.isError) && metas.every((m) => m.isSuccess || m.isError));
  const depths = metas.flatMap((m) => (m.data ? [stackDepthUm(m.data)] : [])).filter((d) => d > 0);
  return { depthUm: settled && depths.length ? Math.min(...depths) : null, settled };
}
