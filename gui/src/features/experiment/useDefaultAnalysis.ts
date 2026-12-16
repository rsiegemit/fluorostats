import { useDataset, useFiles, useMeta } from "@/api/hooks";
import type { Analysis } from "@/api/types";
import { useHeaders } from "./headers";
import { useDatasetOf, useStacksUnder } from "@/features/jobs/useTreeStacks";
import { datasetChannels, defaultAnalysis, holdsBlanks } from "@/lib/defaultAnalysis";
import { dirname } from "@/lib/format";
import { isBlankName } from "@/lib/names";

/** The dataset's stacks whose headers are read to find its usual channels: one request's worth. */
const SAMPLED = 64;

/**
 * The analysis to open on for the stack at `stackPath` (`defaultAnalysis`, from its planes, the channels its dataset's
 * stacks most often carry (`datasetChannels`, so an odd stack opened first never decides) and whether its folder holds
 * no-dye stacks), the same rule wherever an analysis is opened; `settled` is false until the stack's metadata, its
 * folder's listing and its dataset's stack headers have been read (or failed), so nothing is shown that would then
 * switch. With no stack, the rule's general default at once. Nothing is read while `stackPath` is null.
 */
export function useDefaultAnalysis(analyses: readonly Analysis[], stackPath: string | null): { analysis: Analysis | undefined; settled: boolean } {
  const meta = useMeta(stackPath);
  const files = useFiles(stackPath ? dirname(stackPath) : null);
  const dataset = useDatasetOf(stackPath);
  // the dataset is the engine's: its stacks are read once it has answered (or failed)
  const asked = useDataset(stackPath);
  const under = useStacksUnder(stackPath ? dataset : null);
  const sampled = under.paths.filter((p) => !isBlankName(p)).slice(0, SAMPLED);
  const headers = useHeaders(sampled);
  const datasetRead = !asked.isPending && !under.pending && sampled.every((p) => headers.has(p));
  const settled = !stackPath || ((!!meta.data || meta.isError) && (files.isSuccess || files.isError) && datasetRead);
  const own = meta.data?.channels.map((c) => c.name) ?? [];
  const channels = datasetChannels(own, sampled.map((p) => headers.get(p)?.imaging?.channels ?? []));
  const analysis = settled ? defaultAnalysis(analyses, meta.data?.shape[1] ?? null, channels, holdsBlanks([...(files.data?.entries ?? []), ...under.besideBlanks])) : undefined;
  return { analysis, settled };
}
