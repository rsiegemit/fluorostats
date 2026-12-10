import { useId, useState } from "react";
import type { Job, Param } from "@/api/types";
import { useJobs } from "@/api/hooks";
import { Button, Field, Select } from "@/components";
import { FolderPicker } from "@/features/library/FolderPicker";
import { fmtWhen, runStart, sortJobs } from "@/features/jobs/jobModel";
import { useRunLabel } from "@/features/jobs/runLabel";
import { basename, dirname } from "@/lib/format";
import s from "./Commands.module.css";

/** The app's finished runs that saved their objects as label images, newest first, but `exclude` (the run being scored). */
const labelRuns = (jobs: readonly Job[], exclude?: string) => sortJobs(jobs).filter((j) => j.status === "succeeded" && j.labels && j.output_dir !== exclude);

/** A command's second input (a ground truth image or folder, another table), chosen in the library's browser; a folder of
    label images may also be one of the app's own runs that saved them (`exclude`: the run being scored). */
export function FileSetting({ param: p, folder = false, value, onChange, start, exclude }: { param: Param; folder?: boolean; value: unknown; onChange: (v: string) => void; start: string; exclude?: string }) {
  const [picking, setPicking] = useState(false);
  const chosen = typeof value === "string" && value ? value : null;
  const runsId = useId();
  const label = useRunLabel();
  const runs = labelRuns(useJobs().data ?? [], exclude);
  const offerRuns = p.kind === "folder" && runs.length > 0;
  const chosenRun = runs.find((j) => j.output_dir === chosen);
  return (
    <>
      <Field label={p.label} help={p.help}>
        <span className={s.file}>
          <span className={s.fileName} title={chosen ?? undefined}>
            {chosenRun ? label(chosenRun).title : chosen ? basename(chosen) : "None chosen"}
          </span>
          <Button size="sm" onClick={() => setPicking(!picking)} aria-expanded={picking}>
            {chosen ? "Change…" : "Choose…"}
          </Button>
        </span>
      </Field>
      {offerRuns && (
        <Field label="Or one of your runs" help="A run of this app that saved its objects as label images." htmlFor={runsId}>
          <Select id={runsId} value={chosenRun?.output_dir ?? ""} onChange={(e) => onChange(e.target.value)}>
            <option value="">None</option>
            {runs.map((j) => (
              <option key={j.id} value={j.output_dir}>
                {[label(j).title, label(j).detail, fmtWhen(runStart(j))].filter(Boolean).join(" · ")}
              </option>
            ))}
          </Select>
        </Field>
      )}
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
