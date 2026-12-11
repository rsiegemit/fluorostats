import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys, useAnalyses, useJobs, useRun } from "@/api/hooks";
import type { Job, Run } from "@/api/types";
import { Button } from "@/components";
import { isIncomplete } from "@/features/jobs/jobModel";
import { useRunLabel } from "@/features/jobs/runLabel";
import { SWEEP_TITLE, SweepDialog } from "./SweepDialog";
import { sweepable } from "./sweepModel";

/** The analyses run on a whole folder, which can be repeated on the folders beside it (`sweeps.FOLDER`). */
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
 * settings, its choices (the threshold method) and, for a folder run, the folders beside the one it read;
 * a run scored against a ground truth can have each repeat scored too. Then its Sweep tab. `autoOpen`:
 * the palette's request (`?sweep=1`) opens it at once, on one button only.
 */
export function RepeatButton({ job, run, autoOpen = false, footer = false }: { job: Job; run: Run; autoOpen?: boolean; footer?: boolean }) {
  const [params, setParams] = useSearchParams();
  const asked = autoOpen && params.get("sweep") === "1";
  const [open, setOpen] = useState(asked);
  // asked again while the run is on screen (the palette from Results)
  useEffect(() => {
    if (asked) setOpen(true);
  }, [asked]);
  const queryClient = useQueryClient();
  const analysis = useAnalyses().data?.find((a) => a.id === run.tool);
  const jobs = useJobs().data ?? [];
  const runName = useRunLabel()(job).title;
  const score = lastScore(jobs, run.path);
  const truth = truthOf(useRun(open && score ? score.output_dir : null).data);
  const grouped = !!(run.config?.conditions || run.config?.groups);
  const folder = FOLDER_RUNS.includes(job.kind) && !grouped && job.source ? job.source : null;
  // a run that skipped a stack it could not measure wrote its tables for the rest: it can be repeated too
  if (job.sweep || (job.status !== "succeeded" && !isIncomplete(job)) || (sweepable(analysis).length === 0 && !folder)) return null;
  const close = () => {
    setOpen(false);
    if (params.get("sweep")) setParams((p) => Object.fromEntries([...p].filter(([k]) => k !== "sweep")), { replace: true });
  };
  const start = async (setting: string, values: (number | string)[], scored: boolean) => {
    await api.startSweep(job.id, setting, values, scored);
    await queryClient.invalidateQueries({ queryKey: keys.jobs });
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.set("tab", "sweep");
        next.delete("sweep");
        return next;
      },
      { replace: true },
    );
  };
  return (
    <>
      <Button size={footer ? "md" : "sm"} variant={footer ? "quiet" : "secondary"} aria-label={footer ? SWEEP_TITLE : undefined} title={footer ? SWEEP_TITLE : undefined} onClick={() => setOpen(true)}>
        {footer ? "Repeat…" : SWEEP_TITLE}
      </Button>
      {open && (
        <SweepDialog
          analysis={analysis}
          resolved={run.config?.resolved ?? run.config}
          of="this run"
          runName={runName}
          folder={folder}
          truth={score ? (truth ?? "the ground truth it was scored against") : null}
          onClose={close}
          onStart={start}
        />
      )}
    </>
  );
}
