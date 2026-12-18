import { useId, useState } from "react";
import type { Job, Param } from "@/api/types";
import { useJobs } from "@/api/hooks";
import { Button, Field, Select } from "@/components";
import { FolderPicker } from "@/features/library/FolderPicker";
import { fmtWhen, runStart, sortJobs } from "@/features/jobs/jobModel";
import { useRunLabel } from "@/features/jobs/runLabel";
import { basename, dirname } from "@/lib/format";
import s from "./Commands.module.css";
import { useScorable } from "@/features/experiment/savedObjects";
import { SAVE_LABELS, whereSetting } from "@/lib/whereSetting";

/** The app's finished 2D and 3D runs, but `exclude` (the run being scored), newest first: of the same analysis as it (a 3D
    run is never compared with a 2D one), those on the same images first, and among them those that saved their objects as
    label images (the only ones that can be chosen). */
export function segmentationRuns(jobs: readonly Job[], segmenting: readonly string[], exclude?: string): { same: Job[]; other: Job[] } {
  const scored = jobs.find((j) => j.output_dir === exclude) ?? null;
  const source = scored?.source ?? null;
  const kinds = scored && segmenting.includes(scored.kind) ? [scored.kind] : segmenting;
  const runs = sortJobs(jobs).filter((j) => kinds.includes(j.kind) && j.status === "succeeded" && j.output_dir !== exclude);
  const saved = (list: Job[]) => [...list.filter((j) => j.labels), ...list.filter((j) => !j.labels)];
  return { same: saved(runs.filter((j) => source && j.source === source)), other: saved(runs.filter((j) => !source || j.source !== source)) };
}

/** A command's second input (a ground truth image or folder, another table), chosen in the library's browser; a folder of
    label images may also be one of the app's own runs that saved them (`exclude`: the run being scored), e.g. the same
    images segmented with other settings or a repeat at another threshold method. */
export function FileSetting({ param: p, folder = false, value, onChange, start, exclude }: { param: Param; folder?: boolean; value: unknown; onChange: (v: string) => void; start: string; exclude?: string }) {
  const [picking, setPicking] = useState(false);
  const chosen = typeof value === "string" && value ? value : null;
  const label = useRunLabel();
  const runs = segmentationRuns(useJobs().data ?? [], useScorable(), exclude);
  const all = [...runs.same, ...runs.other];
  const chosenRun = all.find((j) => j.output_dir === chosen && j.labels);
  const action = chosen ? "Change…" : "Choose…";
  return (
    <>
      <Field label={p.label} help={p.help}>
        <span className={s.file}>
          <span className={s.fileName} title={chosen ?? undefined}>
            {chosenRun ? label(chosenRun).title : chosen ? basename(chosen) : "None chosen"}
          </span>
          {/* named by the word it shows and then the setting it chooses (WCAG 2.5.3): the dialog's output folder has a "Choose…" too */}
          <Button size="sm" onClick={() => setPicking(!picking)} aria-expanded={picking} aria-label={`${action} ${p.label}`}>
            {action}
          </Button>
        </span>
      </Field>
      {p.kind === "folder" && <RunChoice runs={runs} chosen={chosenRun?.output_dir ?? ""} onChange={onChange} />}
      {picking && (
        <FolderPicker
          title={p.label}
          start={chosen ? dirname(chosen) : start}
          mode={{
            kind: folder ? "folder" : p.kind === "table" ? "table" : "file",
            onPick: (path: string) => {
              onChange(path);
              setPicking(false);
            },
          }}
          onCancel={() => setPicking(false)}
        />
      )}
    </>
  );
}

/** Where the switch that saves label images is, as the analysis form shows it. */
const WHERE_SAVE = whereSetting(SAVE_LABELS);

/** What the run list offers, or why it offers nothing (`count` runs listed, `saved` of them with label images). */
export function runChoiceHelp(count: number, saved: number): string {
  if (count === 0) return `No other run of these images saved its objects as label images yet: run the analysis again with “Save the objects as label images” on (${WHERE_SAVE}) to compare with it.`;
  if (saved === 0) return `No other run saved its objects as label images: run one again with “Save the objects as label images” on (${WHERE_SAVE}) to compare with it.`;
  return "Another run of this app that saved its objects as label images, e.g. the same images with other settings, or a repeat at another threshold method.";
}

/** "Or one of your runs": the app's 2D and 3D runs that saved label images, those on the same images first; one that saved none is left out (the help says why, r12 paper L22).
    With none to choose, only the sentence saying so and how to make one, never an empty "None" list (r13 walk-4 N1). */
function RunChoice({ runs, chosen, onChange }: { runs: ReturnType<typeof segmentationRuns>; chosen: string; onChange: (v: string) => void }) {
  const id = useId();
  const label = useRunLabel();
  const count = runs.same.length + runs.other.length;
  const saved = [...runs.same, ...runs.other].filter((j) => j.labels).length;
  const help = runChoiceHelp(count, saved);
  const option = (j: Job) => (
    <option key={j.id} value={j.output_dir}>
      {[label(j).title, label(j).detail, fmtWhen(runStart(j))].filter(Boolean).join(" · ")}
    </option>
  );
  const [same, other] = [runs.same.filter((j) => j.labels), runs.other.filter((j) => j.labels)];
  if (saved === 0) return <p className={s.note}>{help}</p>;
  return (
    <Field label="Or one of your runs" help={help} htmlFor={id}>
      <Select id={id} value={chosen} onChange={(e) => onChange(e.target.value)}>
        <option value="">None</option>
        {same.length > 0 && <optgroup label="On the same images">{same.map(option)}</optgroup>}
        {other.length > 0 && <optgroup label={same.length ? "On other images" : "Your runs"}>{other.map(option)}</optgroup>}
      </Select>
    </Field>
  );
}
