import { useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys, useAnalyses, useJobs, useRun } from "@/api/hooks";
import type { Job, Run } from "@/api/types";
import { Button } from "@/components";
import { isIncomplete } from "@/features/jobs/jobModel";
import { useRunLabel } from "@/features/jobs/runLabel";
import { SWEEP_TITLE, SweepDialog } from "./SweepDialog";
import { runSettings, sweepable } from "./sweepModel";

/** The analyses run on a folder, which can be repeated on the folders beside it when they read it whole (`sweeps.whole_folder`). */
const FOLDER_RUNS: readonly string[] = ["quant2d", "quant3d"];

/** The newest score of the run in `path` that finished (a validate run reading it), or null. */
export const lastScore = (jobs: readonly Job[], path: string): Job | null =>
  jobs.filter((j) => j.kind === "validate" && j.status === "succeeded" && j.source === path).reduce<Job | null>((a, j) => (!a || j.created > a.created ? j : a), null);

/** The ground truth a score run read, from its record. */
function truthOf(score: Run | undefined): string | null {
  const read = score?.config?.files_read as Record<string, unknown> | undefined;
  return typeof read?.truth === "string" ? read.truth : null;
}

/**
 * "Repeat at other values…" on the run on screen (`job`): its dialog names the run, offers its number
 * settings, its choices (the threshold method) and, for a folder run that read its folder whole (on its own, or as
 * an experiment whose conditions are the folder's subfolders), the folders beside the one it read;
 * a run scored against a ground truth can have each repeat scored too. Then its Sweep tab. Whether it is
 * open is kept in the URL (`?sweep=1`, also the palette's request), not in this component: the run's views
 * remount it when its tables reload. Every button opens it; the one with `autoOpen` (the footer's, on every
 * tab) draws it, so it is drawn once.
 */
export function RepeatButton({ job, run, autoOpen = false, footer = false }: { job: Job; run: Run; autoOpen?: boolean; footer?: boolean }) {
  const [params, setParams] = useSearchParams();
  const open = autoOpen && params.get("sweep") === "1";
  // once the repeats have started, closing the dialog opens the Sweep tab (one change of the URL, never two)
  const started = useRef(false);
  const setOpen = (on: boolean) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (on) next.set("sweep", "1");
        else next.delete("sweep");
        if (!on && started.current) next.set("tab", "sweep");
        started.current = false;
        return next;
      },
      { replace: true },
    );
  const queryClient = useQueryClient();
  const analysis = useAnalyses().data?.find((a) => a.id === run.tool);
  const jobs = useJobs().data ?? [];
  const runName = useRunLabel()(job).title;
  const score = lastScore(jobs, run.path);
  const truth = truthOf(useRun(open && score ? score.output_dir : null).data);
  const folderRun = FOLDER_RUNS.includes(job.kind);
  // whether it read its folder whole, the server says (an experiment's conditions may be exactly the folder's)
  const folders = useQuery({ queryKey: ["sweep-folder", job.id], queryFn: () => api.sweepFolder(job.id), enabled: open && folderRun });
  // a run that skipped a stack it could not measure wrote its tables for the rest: it can be repeated too
  if (job.sweep || (job.status !== "succeeded" && !isIncomplete(job)) || (sweepable(analysis).length === 0 && !folderRun)) return null;
  const close = () => setOpen(false);
  const start = async (setting: string, values: (number | string)[], scored: boolean) => {
    await api.startSweep(job.id, setting, values, scored);
    await queryClient.invalidateQueries({ queryKey: keys.jobs });
    started.current = true;
  };
  return (
    <>
      <Button size={footer ? "md" : "sm"} variant={footer ? "quiet" : "secondary"} aria-label={footer ? SWEEP_TITLE : undefined} title={footer ? SWEEP_TITLE : undefined} onClick={() => setOpen(true)}>
        {footer ? "Repeat…" : SWEEP_TITLE}
      </Button>
      {open && (
        <SweepDialog
          analysis={analysis}
          resolved={runSettings(run)}
          of="this run"
          runName={runName}
          folder={folders.data?.folder ?? null}
          folderWhy={folders.data?.why ?? null}
          truth={score ? (truth ?? "the ground truth it was scored against") : null}
          onClose={close}
          onStart={start}
        />
      )}
    </>
  );
}
