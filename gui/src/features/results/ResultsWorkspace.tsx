import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useJobs, useRun } from "@/api/hooks";
import type { Job } from "@/api/types";
import { sortJobs } from "@/features/jobs/jobModel";
import { defaultRun } from "@/features/jobs/runLabel";
import { SHORTCUTS } from "@/lib/shortcuts";
import { safeLocalStorage } from "@/lib/storage";
import { RunsRail } from "./RunsRail";
import { OpenTable } from "@/features/commands/OpenTable";
import { TablePage } from "@/features/commands/TableActions";
import { RunView } from "./RunView";
import { RunsToggle } from "./RunIndex";
import s from "./ResultsWorkspace.module.css";
import v from "./RunView.module.css";
import { useScorable } from "@/features/experiment/savedObjects";
import { readRecent, withRecent, writeRecent } from "@/lib/recent";

const RECENT_FOLDERS = "fluorostats.recentRunFolders";

/** What the palette may ask of the newest run: set up a trend, a score or a table (or show one opened), open a tab, repeat it at other values. */
const CARRIED = ["trend", "score", "table", "tablePath", "tab", "sweep", "tool"] as const;

/** The palette's requests in `params`, to carry on to the run opened. */
const carried = (params: URLSearchParams): Record<string, string> => Object.fromEntries(CARRIED.flatMap((k) => (params.get(k) ? [[k, params.get(k)!]] : [])));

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

  // Nothing chosen: show the newest analysis run (never a side run such as a plan).
  const scoring = params.get("score") === "1";
  const scorable = useScorable();
  const fallback = !jobId && !path ? defaultRun(sorted, scoring ? scorable : undefined) : undefined;
  useEffect(() => {
    // a request to set up a trend or a score, or a tab asked for (the palette's) carries on to the run opened
    if (fallback) setParams({ job: fallback.id, ...carried(params) }, { replace: true });
  }, [fallback, setParams, params]);

  const { folders, forgetFolder } = useRecentFolders(path, jobId);

  const select = useCallback(
    (next: { job: string } | { path: string }) => {
      setParams(next);
      if ("path" in next) setBrowsing(false);
    },
    [setParams],
  );

  const rail = (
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
  );

  const pane = <RunPane jobId={jobId} job={job} path={path} loading={isPending} rail={rail} browsing={browsing} newest={scoring && !fallback ? (defaultRun(sorted) ?? null) : null} />;
  return <TableOrRun pane={pane} />;
}

const without = (key: string) => (p: URLSearchParams) => Object.fromEntries([...p].filter(([k]) => k !== key));

/** A table opened ("Open a table…", or picked in the library) on its own page in place of the run, Close
    returning to the run; else the run, with the table picker over it while one is being chosen. */
function TableOrRun({ pane }: { pane: ReactNode }) {
  const [params, setParams] = useSearchParams();
  const tablePath = params.get("tablePath");
  if (tablePath)
    return (
      <section className={s.workspace} aria-label="Table">
        <TablePage path={tablePath} onClose={() => setParams(without("tablePath"))} />
      </section>
    );
  return (
    <section className={s.workspace} aria-label="Run">
      {params.get("table") === "1" && <OpenTable onOpen={(p) => setParams((cur) => ({ ...without("table")(cur), tablePath: p }))} onClose={() => setParams(without("table"), { replace: true })} />}
      {pane}
    </section>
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
  /** The list of runs and opened folders. */
  rail: ReactNode;
  browsing: boolean;
  /** Asked to score a run when none here can be: the newest run, to open instead (null: none to score, none at all, or not asked). */
  newest: Job | null;
}

/** What the run pane shows: the chosen job or folder, or, at the top left, one line on why there is nothing to show and what to do. */
function RunPane({ jobId, job, path, loading, rail, browsing, newest }: RunPaneProps) {
  const navigate = useNavigate();
  const [, setParams] = useSearchParams();
  const runs = <RunsToggle open={browsing}>{rail}</RunsToggle>;
  if (jobId && job) return <RunView key={job.id} job={job} path={job.output_dir} runs={runs} />;
  if (path && !jobId) return <RunView key={path} job={null} path={path} runs={runs} />;
  if (loading) return null;
  return (
    <div className={v.view}>
      <div className={v.index} role="group" aria-label="Runs">
        {rail}
      </div>
      <div className={v.main}>
        <h1 className="visually-hidden">Results</h1>
        {jobId ? (
          <p className={v.oneLine}>This run is no longer listed. Open its folder again from All runs.</p>
        ) : newest ? (
          // asked to score, but no run here saved objects to score: say so beside the runs, never "no runs"
          <p className={v.oneLine}>
            No run here can be scored against ground truth: scoring needs a 2D or 3D run that saved its objects.{" "}
            <button type="button" className={v.lineAction} onClick={() => setParams({ job: newest.id })}>
              Open the newest run
            </button>
          </p>
        ) : (
          <p className={v.oneLine}>
            No runs yet. Run an experiment, or open an earlier run's folder from All runs.{" "}
            <button type="button" className={v.lineAction} onClick={() => navigate("/experiment")}>
              {SHORTCUTS.goExperiment.label}
            </button>
          </p>
        )}
      </div>
    </div>
  );
}
