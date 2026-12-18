import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys, useJobs, useTable } from "@/api/hooks";
import type { AnalysisId, Run } from "@/api/types";
import { Button, Notice, NoticeActions } from "@/components";
import { runningHref } from "@/features/experiment/useSubmitRun";
import { runErrorWords } from "@/features/experiment/runErrors";
import { useDataAsk } from "@/features/commands/useDataAsk";
import { fileNamed, parseFailures, type Failure } from "./summaryModel";
import { useSummarySpec } from "./hooks";
import x from "./extras.module.css";
import { stopped } from "@/lib/format";

/** Run the job again without the files it could not measure (its spec, less those), and show it running. */
function useRerun(jobId: string | null) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { attempt, asking } = useDataAsk((e) => setError(`The run did not start again: ${e instanceof Error ? e.message : String(e)}.`));
  const rerun = async (failures: readonly Failure[]) => {
    if (!jobId) return;
    setBusy(true);
    setError(null);
    await attempt(async (answer) => {
      const job = await api.rerunJob(jobId, failures.map((f) => ({ condition: f.condition, file: f.file })), {}, undefined, answer);
      void queryClient.invalidateQueries({ queryKey: keys.jobs });
      navigate(runningHref(job.id));
    });
    setBusy(false);
  };
  return { rerun, error, busy, asking };
}

/** The run record's list of extra fields (aux stacks) it could not measure (`viability_batch.AUX_NOT_MEASURED`). */
const AUX_NOT_MEASURED = "extra_fields_not_measured";

/** The extra fields a run could not measure, from its record: never in its statistics, so the run is complete without them. */
function auxNotMeasured(config: Run["config"]): Failure[] {
  const list = (config as Record<string, unknown> | null | undefined)?.[AUX_NOT_MEASURED];
  if (!Array.isArray(list)) return [];
  return list.flatMap((f) => {
    const o = f as Record<string, unknown> | null;
    if (!o || typeof o !== "object") return [];
    const text = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : "");
    return [{ condition: text("condition"), file: text("stack") || text("file"), error: text("error") }];
  });
}

/** An extra field the run could not measure, said on the board as the run's record says it (corr M4): the run is complete, its tests unchanged. */
export function ExtraFieldsNotice({ run, className }: { run: Run; className?: string }) {
  const missed = auxNotMeasured(run.config);
  if (!missed.length) return null;
  const n = missed.length;
  return (
    <div className={className}>
      <Notice tone="info" title={`${n === 1 ? "1 extra field" : `${n} extra fields`} could not be measured`}>
        <p>Extra fields are never in the statistics, so the results are complete without {n === 1 ? "it" : "them"}.</p>
        <ul className={x.failures} aria-label="Extra fields the run could not measure">
          {missed.map((f, i) => (
            <li key={`${f.condition}/${f.file}-${i}`}>
              <span className={x.file}>{f.condition ? `${f.condition}/${f.file}` : f.file}</span>
              <span>{f.error ? runErrorWords(f.error) : "no reason recorded"}</span>
            </li>
          ))}
        </ul>
      </Notice>
    </div>
  );
}

/** A run that skipped files says so above every view, naming each file and why (failures.csv), with
    the one way on: leave them out and run the analysis again, as it was set up (when this app ran it). */
export function FailuresNotice({ run, tool, className }: { run: Run; tool: AnalysisId | null; className?: string }) {
  const name = useSummarySpec(tool)?.failures;
  const file = name ? fileNamed(run.files, name) : null;
  const table = useTable(file?.path ?? null);
  const job = useJobs().data?.find((j) => j.output_dir === run.path) ?? null;
  const { rerun, error, busy, asking } = useRerun(job?.id ?? null);
  if (!file) return null;
  const failures = table.data ? parseFailures(table.data) : [];
  const n = failures.length;
  const title = n
    ? `Incomplete: ${n === 1 ? "1 file" : `${n} files`} could not be measured`
    : "Incomplete: some files could not be measured";
  const them = n === 1 ? "it" : "them";
  return (
    <div className={className}>
      <Notice tone="warn" title={title}>
        <p>
          Every table, chart and test here leaves {n === 1 ? "this file" : "these files"} out. Fix {them} and run the analysis again to include {them}
          {job ? `, or leave ${them} out of a new run with the same settings.` : "."}
        </p>
        {table.isError && <p>The list of files ({name}) could not be read: {stopped(table.error.message)}</p>}
        {n > 0 && (
          <ul className={x.failures} aria-label="Files not measured">
            {failures.map((f, i) => (
              <li key={`${f.condition}/${f.file}-${i}`}>
                <span className={x.file}>{f.condition ? `${f.condition}/${f.file}` : f.file}</span>
                <span>{f.error ? runErrorWords(f.error) : "no reason recorded"}</span>
              </li>
            ))}
          </ul>
        )}
        {job && n > 0 && (
          <NoticeActions>
            <Button size="sm" loading={busy} onClick={() => void rerun(failures)}>
              {n === 1 ? "Leave it out and run again" : "Leave them out and run again"}
            </Button>
          </NoticeActions>
        )}
        {asking}
        {error && <p role="alert">{error}</p>}
      </Notice>
    </div>
  );
}
