import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys, useAnalyses, useJobs, useRoots } from "@/api/hooks";
import type { Analysis, Run } from "@/api/types";
import { dirname } from "@/lib/format";
import { runningHref } from "@/features/experiment/useSubmitRun";
import { Button, Dialog, Notice } from "@/components";
import { CommandDialog } from "@/features/commands/CommandDialog";
import { useDataAsk } from "@/features/commands/useDataAsk";
import { TOOLS } from "./board/tools";
import { parentRunOf } from "./board/runFacts";
import s from "./RunView.module.css";

/** The setting that saves a run's objects as label images: an analysis that has it is one whose runs can be scored (hc M1). */
const SAVE_LABELS = "save_labels";

/** The analyses whose runs can be scored against a ground truth, from the catalog: those that can save their objects as label images. */
export const scorableIn = (catalog: readonly Pick<Analysis, "id" | "params">[] | undefined): string[] => (catalog ?? []).filter((a) => a.params.some((p) => p.name === SAVE_LABELS)).map((a) => a.id);

/** `scorableIn` the app's catalog. */
export const useScorable = () => scorableIn(useAnalyses().data);

const TITLE = `${TOOLS.score.name}…`;

/** Asked to score a run whose analysis saves no label images (domains, depth, Live/Dead): why it cannot be, never
    advice to turn on a setting it does not have. */
function NotScorable({ onClose }: { onClose: () => void }) {
  return (
    <Dialog
      title={TOOLS.score.name}
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose}>
          OK
        </Button>
      }
    >
      <Notice title="Scoring is not available for this analysis">
        Scoring compares a run&apos;s objects, saved as label images, with true label images. Only 3D network and coverage and 2D coverage can save their objects that way, so this
        analysis cannot be scored. To score a segmentation, run one of those on the same data with “Save the objects as label images” on (under More settings).
      </Notice>
    </Dialog>
  );
}

/** Whether `path` is `root` or lies inside it. */
const within = (path: string, root: string) => path === root || path.startsWith(`${root.replace(/[\\/]+$/, "")}/`) || path.startsWith(`${root.replace(/[\\/]+$/, "")}\\`);

/** Where the ground-truth chooser opens: the folder holding the data folder the run read, so a truth folder beside it and
    the data folder itself both show, and taking the folder as it opens works too (a run of one condition folder reads its
    own folder's truths, `validate_batch.own_truths`); the data folder itself when the folder above it cannot be browsed. */
export function truthStart(read: string | null, roots: readonly string[]): string | undefined {
  if (!read) return undefined;
  const up = dirname(read);
  return roots.some((r) => within(up, r)) ? up : read;
}

/** Run the job again as it was set up, saving its objects as label images, and show it running. */
function useRunSaving(jobId: string | null) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { attempt, asking } = useDataAsk((e) => setError(`The run did not start again: ${(e as Error).message}.`));
  const again = async () => {
    if (!jobId) return;
    setBusy(true);
    setError(null);
    await attempt(async (answer) => {
      const job = await api.rerunJob(jobId, [], { save_labels: true }, undefined, answer);
      void queryClient.invalidateQueries({ queryKey: keys.jobs });
      navigate(runningHref(job.id));
    });
    setBusy(false);
  };
  return { again, error, busy, asking };
}

/** Asked to score a 2D or 3D run that saved no label images: the way on, one click when this app ran it. */
function NotSaved({ path, onClose }: { path: string; onClose: () => void }) {
  const job = useJobs().data?.find((j) => j.output_dir === path) ?? null;
  const { again, error, busy, asking } = useRunSaving(job?.id ?? null);
  return (
    <Dialog
      title={TOOLS.score.name}
      onClose={onClose}
      footer={
        <>
          <Button variant={job ? "secondary" : "primary"} onClick={onClose}>
            {job ? "Cancel" : "OK"}
          </Button>
          {job && (
            <Button variant="primary" loading={busy} onClick={() => void again()}>
              Run again, saving the objects
            </Button>
          )}
        </>
      }
    >
      <Notice title="This run did not save its objects">
        {job
          ? `Scoring compares a run's objects, saved as label images, with true label images. Run it again with the same settings and “Save the objects as label images” on; then choose “${TITLE}” on the new run.`
          : `To score a segmentation against a ground truth, run the analysis again with “Save the objects as label images” on (under More settings), then choose “${TITLE}” on that run.`}
      </Notice>
      {asking}
      {error && <p role="alert">{error}</p>}
    </Dialog>
  );
}

/**
 * A 2D or 3D run's "Score against ground truth…", above its results when it saved its objects:
 * every label image it saved, scored against a folder of true label images matched by name
 * (`validate --batch`). Asked for (`?score=1`, the palette's) on a run that saved none, it says
 * how to make one that does, and runs it again saving them when this app ran it.
 */
export function ScoreRun({ run, path }: { run: Run; path: string }) {
  const [params, setParams] = useSearchParams();
  const roots = useRoots().data?.roots ?? [];
  // kept in the URL, not in this component: the board's views remount it when the run's tables reload
  const open = params.get("score") === "1";
  const kinds = useScorable();
  const scorable = !!run.tool && kinds.includes(run.tool);
  if (!scorable && !open) return null;
  const setOpen = (on: boolean) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (on) next.set("score", "1");
        else next.delete("score");
        return next;
      },
      { replace: true },
    );
  const close = () => setOpen(false);
  if (!scorable) return <NotScorable onClose={close} />;
  const saved = run.config?.save_labels === true;
  // the chooser opens beside the data folder the run read (`truthStart`)
  const read = typeof run.config?.input_dir === "string" ? run.config.input_dir : null;
  return (
    <>
      {saved && (
        <p className={s.scoreBar}>
          This run saved its objects as label images.
          <Button size="sm" onClick={() => setOpen(true)}>
            {TITLE}
          </Button>
        </p>
      )}
      {open && saved && <CommandDialog command="validate" input={path} given={{ batch: true, pair_by: "stem" }} run={parentRunOf(run)} browseFrom={truthStart(read, roots)} onClose={close} />}
      {open && !saved && <NotSaved path={path} onClose={close} />}
    </>
  );
}
