import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FolderOpen } from "lucide-react";
import { useJobs, useRun } from "@/api/hooks";
import type { Job } from "@/api/types";
import { Button, EmptyState } from "@/components";
import { sortJobs } from "@/features/jobs/jobModel";
import { readRecent, withRecent, writeRecent } from "@/features/jobs/paletteModel";
import { safeLocalStorage } from "@/lib/storage";
import { RunsRail } from "./RunsRail";
import { RunView } from "./RunView";
import s from "./ResultsWorkspace.module.css";

const RECENT_FOLDERS = "fluorostats.recentRunFolders";

/** Results: the runs on the left, the chosen run's summary, tables, figures and record. */
export function ResultsWorkspace() {
  const [params, setParams] = useSearchParams();
  const { data: jobs, isPending, isError } = useJobs();
  const jobId = params.get("job");
  const path = params.get("path");
  const [browsing, setBrowsing] = useState(params.get("browse") === "1");

  useEffect(() => {
    if (params.get("browse") === "1") setBrowsing(true);
  }, [params]);

  const sorted = sortJobs(jobs ?? []);
  const job = jobId ? (sorted.find((j) => j.id === jobId) ?? null) : null;

  // Nothing chosen: show the newest run.
  const fallback = !jobId && !path ? sorted[0] : undefined;
  useEffect(() => {
    if (fallback) setParams({ job: fallback.id }, { replace: true });
  }, [fallback, setParams]);

  const { folders, forgetFolder } = useRecentFolders(path, jobId);

  const select = useCallback(
    (next: { job: string } | { path: string }) => {
      setParams(next);
      if ("path" in next) setBrowsing(false);
    },
    [setParams],
  );

  return (
    <div className={s.workspace}>
      <aside className={s.rail} aria-label="Runs">
        <RunsRail
          jobs={sorted}
          loading={isPending}
          failed={isError}
          folders={folders}
          selectedJob={jobId}
          selectedPath={jobId ? null : path}
          browsing={browsing}
          onBrowse={setBrowsing}
          onSelect={select}
          onForget={forgetFolder}
        />
      </aside>
      <section className={s.main} aria-label="Run">
        <RunPane jobId={jobId} job={job} path={path} loading={isPending} onOpenFolder={() => setBrowsing(true)} />
      </section>
    </div>
  );
}

/** The recent folders, kept in local storage. */
function useRecentFolders(path: string | null, jobId: string | null) {
  const [folders, setFolders] = useState<string[]>(() => readRecent(safeLocalStorage(), RECENT_FOLDERS));

  // A folder that opened (from the rail or a ?path= link) joins the recent folders;
  // one the server cannot read as results does not.
  const opened = useRun(path && !jobId ? path : null);
  const openedOk = opened.isSuccess;
  useEffect(() => {
    if (!path || jobId || !openedOk) return;
    setFolders((list) => {
      if (list[0] === path) return list;
      const updated = withRecent(list, path, 8);
      writeRecent(safeLocalStorage(), updated, RECENT_FOLDERS);
      return updated;
    });
  }, [path, jobId, openedOk]);

  const forgetFolder = (p: string) =>
    setFolders((list) => {
      const updated = list.filter((x) => x !== p);
      writeRecent(safeLocalStorage(), updated, RECENT_FOLDERS);
      return updated;
    });

  return { folders, forgetFolder };
}

interface RunPaneProps {
  jobId: string | null;
  job: Job | null;
  path: string | null;
  loading: boolean;
  onOpenFolder: () => void;
}

/** What the main pane shows: the chosen job or folder, or why there is nothing to show. */
function RunPane({ jobId, job, path, loading, onOpenFolder }: RunPaneProps) {
  if (jobId && job) return <RunView key={job.id} job={job} path={job.output_dir} />;
  if (jobId && loading) return null;
  if (jobId)
    return (
      <EmptyState title="This run is not in the list">
        The job “{jobId}” is not known to this FluoroStats session. It may belong to another work folder; open its output folder
        instead.
      </EmptyState>
    );
  if (path) return <RunView key={path} job={null} path={path} />;
  if (loading) return null;
  return (
    <EmptyState
      icon={<FolderOpen size={28} strokeWidth={1.5} />}
      title="No results yet"
      action={
        <Button variant="primary" onClick={onOpenFolder}>
          Open a results folder
        </Button>
      }
    >
      Runs started from Experiment appear here as they run. You can also open the output folder of an earlier run, from this app or
      the command line, to read its tables, figures and record.
    </EmptyState>
  );
}
