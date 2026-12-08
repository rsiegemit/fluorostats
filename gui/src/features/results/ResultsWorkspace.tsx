import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FolderOpen } from "lucide-react";
import { useJobs, useRun } from "@/api/hooks";
import { Button, EmptyState } from "@/components";
import { sortJobs } from "@/features/jobs/jobModel";
import { readRecent, safeLocalStorage, withRecent, writeRecent } from "@/features/jobs/paletteModel";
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
  const [folders, setFolders] = useState<string[]>(() => readRecent(safeLocalStorage(), RECENT_FOLDERS));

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

  const select = useCallback(
    (next: { job: string } | { path: string }) => {
      setParams(next);
      if ("path" in next) setBrowsing(false);
    },
    [setParams],
  );

  const forgetFolder = (p: string) =>
    setFolders((list) => {
      const updated = list.filter((x) => x !== p);
      writeRecent(safeLocalStorage(), updated, RECENT_FOLDERS);
      return updated;
    });

  let main;
  if (jobId && job) main = <RunView key={job.id} job={job} path={job.output_dir} />;
  else if (jobId && isPending) main = null;
  else if (jobId)
    main = (
      <EmptyState title="This run is not in the list">
        The job “{jobId}” is not known to this FluoroStats session. It may belong to another work folder; open its output folder
        instead.
      </EmptyState>
    );
  else if (path) main = <RunView key={path} job={null} path={path} />;
  else if (!isPending)
    main = (
      <EmptyState
        icon={<FolderOpen size={28} strokeWidth={1.5} />}
        title="No results yet"
        action={
          <Button variant="primary" onClick={() => setBrowsing(true)}>
            Open a results folder
          </Button>
        }
      >
        Runs started from Experiment appear here as they run. You can also open the output folder of an earlier run, from this
        app or the command line, to read its tables, figures and record.
      </EmptyState>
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
        {main}
      </section>
    </div>
  );
}
