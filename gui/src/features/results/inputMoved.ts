// Whether the folder a finished run read has moved since: said in its header as it opens, never only once Repeat
// is pressed (r15 ood L20). The server answers what Repeat would find (`sweeps.folder_sweep`, `repeats.record_repeat`).

import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Job, Run } from "@/api/types";
import { basename } from "@/lib/format";
import { isAnalysisKind } from "@/lib/runName";

/** How long a run's answer holds before its header asks again (ms): a folder moved back reads as there within a minute. */
const MOVED_CHECK_MS = 60_000;

/** The header's fact on a run whose input folder `missing` is gone. */
export const movedFact = (missing: string) => `input moved: “${basename(missing)}” is no longer where this run read it`;

/** The folder a run of an analysis read, when it is gone: its job's (`job`), else its record's (`run` in `path`); null else. */
export function useInputMoved(job: Job | null, run: Run | null, path: string, tool: string | null): string | null {
  const on = !!tool && isAnalysisKind(tool) && (job ? job.status === "succeeded" : !!run?.config);
  const said = useQuery({
    queryKey: ["input-moved", job?.id ?? path],
    queryFn: async () => (job ? (await api.sweepFolder(job.id)).missing : (await api.recordRepeat(path)).missing) ?? null,
    enabled: on,
    staleTime: MOVED_CHECK_MS,
  });
  return on && said.data ? movedFact(said.data) : null;
}
