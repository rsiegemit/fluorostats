import { useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys, useAnalyses, useJobs, useRun } from "@/api/hooks";
import type { DataAnswer, Job, Run } from "@/api/types";
import { Button } from "@/components";
import { basename } from "@/lib/format";
import { isIncomplete } from "@/features/jobs/jobModel";
import { useRunLabel } from "@/features/jobs/runLabel";
import { SWEEP_TITLE, SweepDialog } from "./SweepDialog";
import { runSettings, sweepable } from "./sweepModel";

/** The newest score of the run in `path` that finished (a validate run reading it), or null. */
const lastScore = (jobs: readonly Job[], path: string): Job | null =>
  jobs.filter((j) => j.kind === "validate" && j.status === "succeeded" && j.source === path).reduce<Job | null>((a, j) => (!a || j.created > a.created ? j : a), null);

/** Whether the run on screen is itself a repeat: its job's, else its record's `sweep`. */
const isRepeat = (job: Job | undefined, run: Run) => (job ? !!job.sweep : !!run.config?.sweep);

/** Whether the run wrote its tables: its job succeeded or skipped only stacks it could not measure; a run no job ran,
    by its record's status (a run still going, or stopped, has only its marker). A record from before runs kept a status
    was written once the run had finished. */
export const finished = (job: Job | undefined, run: Run) => (job ? job.status === "succeeded" || isIncomplete(job) : run.config?.status === undefined || ["complete", "incomplete"].includes(String(run.config.status)));

/** The folder the run can be repeated beside, why not, and for a run no job ran why it cannot be repeated at all, and
    the folder it read when that is gone (`input`: where the user says it is now). */
async function repeatable(job: Job | undefined, path: string, input: string | null): Promise<{ folder: string | null; why: string | null; refused: string | null; missing: string | null }> {
  if (job) {
    // a job's run too: its repeats never start on stacks that are no longer where it read them
    const said = await api.sweepFolder(job.id, input ?? undefined);
    return { folder: said.folder, why: said.why, refused: said.refused ?? null, missing: said.missing ?? null };
  }
  const said = await api.recordRepeat(path, input ?? undefined);
  return { folder: said.folder, why: said.folder_why, refused: said.why, missing: said.missing ?? null };
}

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
 * remount it when its tables reload. Every button opens it; the one with `autoOpen` draws it, so it is drawn once: the
 * run's own view draws it with `bare` (no button), where the run index folding away (a narrow window, 200 % zoom) takes no
 * dialog with it. A run no job ran (a results folder opened from disk) is repeated from its record
 * (`api.recordRepeat`): the dialog says why when an input it read is gone, and its repeats are written among
 * FluoroStats's runs, never beside the folder.
 */
export function RepeatButton({ job, run, autoOpen = false, footer = false, bare = false }: { job?: Job; run: Run; autoOpen?: boolean; footer?: boolean; bare?: boolean }) {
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
  const analysis = useAnalyses().data?.find((a) => a.id === (job?.kind ?? run.tool));
  const jobs = useJobs().data ?? [];
  const runLabel = useRunLabel();
  // the title the run's header gives it: its job's, else its record's, else its folder's name
  const recorded = (run.config?.resolved as { title?: unknown } | undefined)?.title;
  const runName = job ? runLabel(job).title : (typeof recorded === "string" && recorded) || basename(run.path);
  const score = lastScore(jobs, run.path);
  const truth = truthOf(useRun(open && score ? score.output_dir : null).data);
  // an analysis run on a folder (the catalog's `input`) can be repeated on the folders beside it when it read it whole
  const folderRun = analysis?.input === "folder";
  // where the folder the run read is now, when it moved (chosen in the dialog)
  const [input, setInput] = useState<string | null>(null);
  // whether it read its folder whole, the server says (an experiment's conditions may be exactly the folder's); for a
  // run no job ran, also whether what it read is still there to run again
  const folders = useQuery({ queryKey: ["sweep-folder", job?.id ?? run.path, input], queryFn: () => repeatable(job, run.path, input), enabled: open });
  // a run that skipped a stack it could not measure wrote its tables for the rest: it can be repeated too
  if (isRepeat(job, run) || !finished(job, run) || (sweepable(analysis).length === 0 && !folderRun)) return null;
  const close = () => setOpen(false);
  const start = async (setting: string, values: (number | string)[], scored: boolean, answer: DataAnswer = {}) => {
    await (job ? api.startSweep(job.id, setting, values, scored, input ?? undefined, answer) : api.startRecordSweep(run.path, setting, values, scored, input ?? undefined));
    await queryClient.invalidateQueries({ queryKey: keys.jobs });
    started.current = true;
  };
  return (
    <>
      {!bare && <Button size={footer ? "md" : "sm"} variant={footer ? "quiet" : "secondary"} onClick={() => setOpen(true)}>{SWEEP_TITLE}</Button>}
      {open && (
        <SweepDialog
          analysis={analysis}
          resolved={runSettings(run, analysis)}
          of="this run"
          runName={runName}
          folder={folders.data?.folder ?? null}
          folderWhy={folders.data?.why ?? null}
          refused={folders.data?.refused ?? null}
          // after a folder that did not hold them, the picker opens beside that folder to choose another (r13 walk-6 M3)
          missing={folders.data?.missing ? (input ?? folders.data.missing) : null}
          onRelocate={setInput}
          relocated={input && !folders.data?.refused ? { folder: input, stacks: job?.total ?? null } : null}
          truth={score ? (truth ?? "the ground truth it was scored against") : null}
          onClose={close}
          onStart={start}
          check={(setting, values) => api.checkSweep(job ? { job: job.id } : { path: run.path }, setting, values)}
        />
      )}
    </>
  );
}
