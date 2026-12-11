import type { Job } from "@/api/types";
import { isAnalysisId } from "@/lib/analyses";
import { basename, fileStem } from "@/lib/format";
import { datasetName } from "@/lib/runName";

/** The document Results shows, for the top bar and the window title: the table opened on its own
    page, else the open run's data folder (an analysis) or file (a command), else a results folder
    opened from disk; null while nothing is open or the run is not yet listed. */
export function resultsDocumentName(params: URLSearchParams, jobs: readonly Job[] | undefined): string | null {
  const table = params.get("tablePath");
  if (table) return fileStem(basename(table));
  const id = params.get("job");
  if (id) {
    const job = jobs?.find((j) => j.id === id);
    if (!job) return null;
    if (!job.source) return job.label || null;
    return isAnalysisId(job.kind) ? datasetName(job.source) : fileStem(basename(job.source));
  }
  const path = params.get("path");
  return path ? datasetName(path) : null;
}
