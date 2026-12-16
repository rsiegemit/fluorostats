import type { Job } from "@/api/types";
import { isAnalysisId } from "@/lib/analyses";
import { basename, commonFolder, fileStem, within } from "@/lib/format";
import { datasetName } from "@/lib/runName";

/** The run that wrote a command's input: the listed run whose folder holds that file, or is that folder (a score of a
    run reads its whole folder, so its window is named after the run's data, never "output": r13 walk-4). */
const parentRun = (source: string, jobs: readonly Job[]) =>
  jobs.find((j) => !!j.output_dir && within(source, j.output_dir));

/** The analysis run whose data a job's document is named after: itself, or for a command the run that wrote its
    table (through a table of a table too); null for a run that recorded no source or a command whose run is gone. */
function dataRun(job: Job, jobs: readonly Job[], seen: ReadonlySet<string> = new Set()): Job | null {
  if (!job.source) return null;
  if (isAnalysisId(job.kind)) return job;
  const parent = parentRun(job.source, jobs);
  return parent && !seen.has(parent.id) ? dataRun(parent, jobs, new Set([...seen, job.id])) : null;
}

/** The open run of Results (`?job=`), once listed. */
const openJob = (params: URLSearchParams, jobs: readonly Job[] | undefined) => {
  const id = params.get("job");
  return id && !params.get("tablePath") ? (jobs?.find((j) => j.id === id) ?? null) : null;
};

/** The data folder the open run read (its own, or the run's that wrote its table): what the engine is asked the
    dataset of (`/api/dataset`), so a one-condition run is named after its dataset, never its condition's folder. */
export function resultsDataFolder(params: URLSearchParams, jobs: readonly Job[] | undefined): string | null {
  const job = openJob(params, jobs);
  return (job && jobs && dataRun(job, jobs)?.source) || null;
}

/** The document Results shows, for the top bar and the window title: the table opened on its own page, else the open
    run's data's dataset (`dataset`, the engine's dataset folder of `resultsDataFolder`, once known; else that folder),
    a command whose run is gone by its file, a run that recorded no source by its own name; else a results folder
    opened from disk; null while nothing is open or the run is not yet listed. */
export function resultsDocumentName(params: URLSearchParams, jobs: readonly Job[] | undefined, dataset: string | null = null, title: string | null = null, read: string | null = null): string | null {
  const table = params.get("tablePath");
  if (table) return fileStem(basename(table));
  if (params.get("job")) {
    const job = openJob(params, jobs);
    if (!job || !jobs) return null;
    const run = dataRun(job, jobs);
    if (run?.source) return datasetName(dataset ?? run.source);
    return job.source ? fileStem(basename(job.source)) : job.label || null;
  }
  const path = params.get("path");
  // a folder opened from disk by the dataset its record read, as a job's run is (`read`, `recordDataFolder`: r15 Live/Dead
  // L-n), else its record's title, its folder's name only without either (r13 walk-1 M-k)
  if (path && read) return datasetName(dataset ?? read);
  return path ? title || datasetName(path) : null;
}

/** The dataset folder a run's record says it was filled from (`data_folder`), else the folder holding every stack it says it read
    (`files_read.stacks`, for a run from before the record named it), or null when it names none. */
export function recordDataFolder(config: Record<string, unknown> | null | undefined): string | null {
  if (typeof config?.data_folder === "string" && config.data_folder) return config.data_folder;
  const read = config?.files_read;
  const stacks = read && typeof read === "object" ? (read as { stacks?: unknown }).stacks : null;
  return Array.isArray(stacks) ? commonFolder(stacks.filter((p): p is string => typeof p === "string")) : null;
}

/** The title a run's record gives it (a manifest run's `title`, at its top or in what it resolved), or null. */
export function recordTitle(config: Record<string, unknown> | null | undefined): string | null {
  const resolved = config?.resolved;
  const own = (o: unknown) => (o && typeof o === "object" && typeof (o as { title?: unknown }).title === "string" ? (o as { title: string }).title.trim() : "");
  return own(resolved) || own(config) || null;
}
