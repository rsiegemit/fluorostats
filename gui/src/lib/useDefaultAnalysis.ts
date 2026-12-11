import { useFiles, useMeta } from "@/api/hooks";
import type { Analysis } from "@/api/types";
import { defaultAnalysis, holdsBlanks } from "./defaultAnalysis";
import { dirname } from "./format";

/**
 * The analysis to open on for the stack at `stackPath` (`defaultAnalysis`, from its planes, its channels and whether
 * its folder holds no-dye stacks), the same rule wherever an analysis is opened; `settled` is false until the stack's
 * metadata and its folder's listing have been read (or failed), so nothing is shown that would then switch. With no
 * stack, the rule's general default at once. Nothing is read while `stackPath` is null.
 */
export function useDefaultAnalysis(analyses: readonly Analysis[], stackPath: string | null): { analysis: Analysis | undefined; settled: boolean } {
  const meta = useMeta(stackPath);
  const files = useFiles(stackPath ? dirname(stackPath) : null);
  const settled = !stackPath || ((!!meta.data || meta.isError) && (files.isSuccess || files.isError));
  const channels = meta.data?.channels.map((c) => c.name) ?? [];
  const analysis = settled ? defaultAnalysis(analyses, meta.data?.shape[1] ?? null, channels, holdsBlanks(files.data?.entries ?? [])) : undefined;
  return { analysis, settled };
}
