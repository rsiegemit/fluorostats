import type { Job } from "@/api/types";
import { isAnalysisId } from "@/lib/analyses";
import { basename, fileStem } from "@/lib/format";
import { datasetName } from "@/lib/runName";

/** The run that wrote a command's input: the listed run whose folder holds that file. */
const parentRun = (source: string, jobs: readonly Job[]) =>
  jobs.find((j) => {
    const dir = j.output_dir?.replace(/[\\/]+$/, "");
    return !!dir && (source.startsWith(`${dir}/`) || source.startsWith(`${dir}\\`));
  });

/** The name of a run's document: an analysis's data folder; a command's, the run that wrote its table (a
    run's table is named after its run's data, never "viability_per_stack"), else its file; a run that
    recorded no source, its own name. */
function runDocumentName(job: Job, jobs: readonly Job[], seen: ReadonlySet<string> = new Set()): string | null {
  if (!job.source) return job.label || null;
  if (isAnalysisId(job.kind)) return datasetName(job.source);
  const parent = parentRun(job.source, jobs);
  return parent && !seen.has(parent.id) ? runDocumentName(parent, jobs, new Set([...seen, job.id])) : fileStem(basename(job.source));
}

/** The document Results shows, for the top bar and the window title: the table opened on its own
    page, else the open run's (`runDocumentName`), else a results folder opened from disk; null while
    nothing is open or the run is not yet listed. */
export function resultsDocumentName(params: URLSearchParams, jobs: readonly Job[] | undefined): string | null {
  const table = params.get("tablePath");
  if (table) return fileStem(basename(table));
  const id = params.get("job");
  if (id) {
    const job = jobs?.find((j) => j.id === id);
    return job && jobs ? runDocumentName(job, jobs) : null;
  }
  const path = params.get("path");
  return path ? datasetName(path) : null;
}
