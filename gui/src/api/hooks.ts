// React Query hooks for the read-only API. Mutations and previews live with the
// features that call them.

import { useQueries, useQuery } from "@tanstack/react-query";
import { host } from "@/lib/host";
import { api, ApiError } from "./client";
import type { AnalysisId, CommandId, Job, Run } from "./types";
import type { StackLayout } from "./client";

export const keys = {
  roots: ["roots"] as const,
  files: (path: string) => ["files", path] as const,
  dataset: (path: string) => ["dataset", path] as const,
  dataFolder: (path: string) => ["dataFolder", path] as const,
  /** A folder and the folders under it, as a fill reads them. */
  fillTree: (path: string) => ["fillTree", path] as const,
  meta: (path: string) => ["meta", path] as const,
  duplicates: (paths: readonly string[]) => ["duplicates", ...paths] as const,
  channelFiles: (paths: readonly string[]) => ["channelFiles", ...paths] as const,
  histogram: (path: string, ch: number) => ["histogram", path, ch] as const,
  analyses: ["analyses"] as const,
  commands: ["commands"] as const,
  palette: ["palette"] as const,
  formats: ["formats"] as const,
  jobs: ["jobs"] as const,
  run: (path: string) => ["run", path] as const,
  table: (path: string) => ["table", path] as const,
  estimate: (kind: string, path: string, downsampleXy: number | undefined) => ["estimate", kind, path, downsampleXy ?? null] as const,
};

export const useHealth = () => useQuery({ queryKey: ["health"], queryFn: api.health, staleTime: Infinity });

/** The readable roots; `fresh`: asked again on mount (a picker, so a root moved away since is no longer offered: r14 walk-2 L-i). */
export const useRoots = (fresh = false) => useQuery({ queryKey: keys.roots, queryFn: api.roots, staleTime: Infinity, ...(fresh ? { refetchOnMount: "always" as const } : {}) });

export const useFiles = (path: string | null) =>
  useQuery({ queryKey: keys.files(path ?? ""), queryFn: () => api.files(path!), enabled: !!path });

/** Ask again, a few times, for an answer dropped on its way or refused by a busy engine (no status, or 5xx: a request cut
    while macOS asked for the folder); a 4xx will not change. */
export const transientRetry = (count: number, error: unknown) => !(error instanceof ApiError && error.status < 500) && count < 3;

/** The dataset folder of the stack at `path` (the engine's rule); nothing is asked while `path` is null. A dropped or
    busy answer is asked again a few times (`transientRetry`); a failure is then kept, not asked again by each view that
    mounts (Explore swapped its views on every new ask, without end). */
export const useDataset = (path: string | null) =>
  useQuery({
    queryKey: keys.dataset(path ?? ""),
    queryFn: () => api.dataset(path!),
    enabled: !!path,
    staleTime: Infinity,
    retry: transientRetry,
    retryOnMount: false,
  });

/** What the data guard says of a run kept in the folder at `path` (nothing is asked while `path` is null). */
export const useDataFolder = (path: string | null) =>
  useQuery({ queryKey: keys.dataFolder(path ?? ""), queryFn: () => api.dataFolder(path!), enabled: !!path, retry: false });

/** `recheck`: asked again each time the view mounts, so a stack that went while the view was away (its folder moved or
    renamed) is found missing on return, never drawn from what was read before (r35 prep L-q). */
export const useMeta = (path: string | null, recheck = false) =>
  useQuery({ queryKey: keys.meta(path ?? ""), queryFn: () => api.meta(path!), enabled: !!path, staleTime: Infinity, ...(recheck ? { refetchOnMount: "always" as const } : {}) });

/** `values` with the defaults that suit one scale of stack fitted to `stacks` by the engine (`api.fit`), the settings
    in `given` kept as set; nothing is asked while `stacks` is null. A failed fit is asked again (the app's retry), as a
    busy engine can drop one: Run never goes ahead on the catalog's values for want of an answer (r37 app-real N1). */
export const useFit = (values: Record<string, unknown>, stacks: readonly StackLayout[] | null, given: readonly string[]) =>
  useQuery({ queryKey: ["fit", values, stacks, given], queryFn: () => api.fit(values, stacks!, given), enabled: stacks !== null, staleTime: Infinity });

export const useHistogram = (path: string | null, channel: number) =>
  useQuery({
    queryKey: keys.histogram(path ?? "", channel),
    queryFn: () => api.histogram(path!, channel),
    enabled: !!path,
    staleTime: Infinity,
  });

/** What a preview of `kind` on the stack at `path` would need, pooled `downsampleXy` (the analysis's default when undefined). */
export const usePreviewEstimate = (kind: AnalysisId | null, path: string | null, downsampleXy: number | undefined) =>
  useQuery({
    queryKey: keys.estimate(kind ?? "", path ?? "", downsampleXy),
    queryFn: () => api.previewEstimate(kind!, path!, downsampleXy),
    enabled: !!kind && !!path,
    staleTime: Infinity,
  });

export const useAnalyses = () => useQuery({ queryKey: keys.analyses, queryFn: api.analyses, staleTime: Infinity });

/** The table and stack commands (stats, power, figure, project, render). */
/** The file names a command writes, in the catalog's order ([] until the catalog is read). */
export const useCommandOutputs = (id: CommandId): string[] => useCommandCatalog().data?.find((c) => c.id === id)?.outputs.map((o) => o.file) ?? [];

export const useCommandCatalog = () => useQuery({ queryKey: keys.commands, queryFn: api.commands, staleTime: Infinity });

export const usePalette = () => useQuery({ queryKey: keys.palette, queryFn: api.palette, staleTime: Infinity });

export const useFormats = () => useQuery({ queryKey: keys.formats, queryFn: api.formats, staleTime: Infinity });

/** How often the list of runs is asked for again while one runs or waits, so progress and finishes show. */
export const JOBS_POLL_MS = 2000;
/** How often when none does: only a run started elsewhere (another window, the command line) is waited for, so the
    app goes quiet (this app's own runs are asked for at once when started). */
export const JOBS_IDLE_POLL_MS = 15000;

/** The polling interval for the runs listed so far (`jobs`, undefined before the first answer). */
export const jobsPollMs = (jobs: readonly Job[] | undefined) =>
  !jobs || jobs.some((j) => j.status === "running" || j.status === "queued") ? JOBS_POLL_MS : JOBS_IDLE_POLL_MS;

/** Asked for in the background too in the desktop app: a run left running behind a hidden window still says when it ends (Dock and notification). */
export const useJobs = () => useQuery({ queryKey: keys.jobs, queryFn: api.jobs, refetchInterval: (q) => jobsPollMs(q.state.data), refetchIntervalInBackground: host.desktop });

export const useRun = (path: string | null) =>
  useQuery({ queryKey: keys.run(path ?? ""), queryFn: () => api.run(path!), enabled: !!path });

/** Several runs' records at once, in the order of `paths` (each undefined until read). */
export const useRuns = (paths: readonly string[]): (Run | undefined)[] =>
  useQueries({ queries: paths.map((p) => ({ queryKey: keys.run(p), queryFn: () => api.run(p) })) }).map((q) => q.data);

/** A run table, every row of it: charts and their counts are drawn from all of them, never from the first few thousand. */
export const useTable = (path: string | null) =>
  useQuery({ queryKey: keys.table(path ?? ""), queryFn: () => api.table(path!, 0), enabled: !!path, staleTime: Infinity });
