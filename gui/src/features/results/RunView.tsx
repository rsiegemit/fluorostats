import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { api, ApiError } from "@/api/client";
import { keys, useRun } from "@/api/hooks";
import type { AnalysisId, CommandId, Job, Run } from "@/api/types";
import { Badge, Button, EmptyState, IconButton, Notice, Skeleton, Tabs } from "@/components";
import { durationText, fmtWhen, isActive, statusLabel, statusTone, upsertJob } from "@/features/jobs/jobModel";
import { useKindLabel } from "@/lib/kindLabel";
import { useNow } from "@/features/jobs/useNow";
import { useApp } from "@/app/store";
import { basename, commonFolder } from "@/lib/format";
import { useCopy } from "@/lib/useCopy";
import { LivePanel, StoppedPanel } from "./JobPanels";
import { SummaryTab } from "./SummaryTab";
import { TablesTab } from "./TablesTab";
import { FiguresTab } from "./FiguresTab";
import { sampleNames } from "./figures";
import { RecordTab } from "./RecordTab";
import { FailuresNotice } from "./FailuresNotice";
import { isAnalysisId } from "@/lib/analyses";
import { isCommandId } from "@/features/commands/commandModel";
import { CommandSummary } from "./CommandSummary";
import s from "./RunView.module.css";

type Tab = "summary" | "tables" | "figures" | "record";
const TABS: Tab[] = ["summary", "tables", "figures", "record"];

/** One run: a header with the facts, then live progress, the failure, or its results. */
export function RunView({ job, path }: { job: Job | null; path: string }) {
  const finished = !job || job.status === "succeeded";
  const run = useRun(finished ? path : null);
  const tool = (run.data?.tool ?? job?.kind ?? null) as string | null;

  // The top bar names the experiment: the folder every stack of this run came from.
  const setFolderPath = useApp((st) => st.setFolderPath);
  useEffect(() => {
    const read = (run.data?.config as { files_read?: { stacks?: unknown } } | null)?.files_read?.stacks;
    const stacks = Array.isArray(read) ? read.filter((p): p is string => typeof p === "string") : [];
    if (stacks.length) setFolderPath(commonFolder(stacks));
  }, [run.data, setFolderPath]);

  return (
    <div className={s.view}>
      <RunHeader job={job} path={path} run={run.data ?? null} tool={tool} />
      <div className={s.body}>
        {job && isActive(job.status) ? (
          <LivePanel job={job} />
        ) : job && !finished ? (
          <StoppedPanel job={job} />
        ) : run.isPending ? (
          <div className={s.loading}>
            <Skeleton height={34} width={320} />
            <Skeleton height={220} />
            <Skeleton height={220} />
          </div>
        ) : run.isError ? (
          <div className={s.pad}>
            {run.error instanceof ApiError && run.error.status === 404 ? (
              <Notice tone="error" title="No FluoroStats results here">
                This folder has no run record (run_config.json), so it was not written by a FluoroStats run, or the run stopped
                before writing it. Open the folder a run wrote its tables into.
              </Notice>
            ) : (
              <Notice tone="error" title="These results could not be read">
                {run.error.message}. If the folder was moved or deleted, open it again from its new place.
              </Notice>
            )}
          </div>
        ) : run.data ? (
          <Finished run={run.data} tool={isAnalysisId(tool) ? tool : null} command={isCommandId(tool) ? tool : null} />
        ) : null}
      </div>
    </div>
  );
}

/** Cancel a job, keeping the jobs list current with the server's answer. */
function useCancelRun(job: Job | null) {
  const queryClient = useQueryClient();
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const cancel = async () => {
    if (!job) return;
    setCancelling(true);
    setCancelError(null);
    try {
      const updated = await api.cancelJob(job.id);
      queryClient.setQueryData<Job[]>(keys.jobs, (old) => upsertJob(old, updated));
    } catch (e) {
      setCancelError(`Could not cancel: ${e instanceof Error ? e.message : String(e)}. Try again.`);
    } finally {
      setCancelling(false);
    }
  };

  return { cancel, cancelling, cancelError };
}

function RunHeader({ job, path, run, tool }: { job: Job | null; path: string; run: Run | null; tool: string | null }) {
  const now = useNow(1000);
  const kindLabel = useKindLabel();
  const { copy, copied, failed } = useCopy();
  const { cancel, cancelling, cancelError } = useCancelRun(job);
  const resolvedTitle = (run?.config?.resolved as { title?: unknown } | undefined)?.title;
  const title = job?.label || (typeof resolvedTitle === "string" && resolvedTitle) || basename(path);

  return (
    <header className={s.header}>
      <div className={s.titleRow}>
        <h1 className={s.title}>{title}</h1>
        {job && <Badge tone={statusTone(job.status)}>{statusLabel(job.status)}</Badge>}
        {job && isActive(job.status) && (
          <Button variant="secondary" size="sm" loading={cancelling} onClick={() => void cancel()} className={s.cancel}>
            Cancel run
          </Button>
        )}
      </div>
      <RunFacts job={job} tool={tool} path={path} now={now} kindLabel={kindLabel} copied={copied} failed={failed} onCopy={() => void copy(path)} />
      {cancelError && (
        <p className={s.cancelError} role="alert">
          {cancelError}
        </p>
      )}
    </header>
  );
}

interface RunFactsProps {
  job: Job | null;
  tool: string | null;
  path: string;
  now: number;
  kindLabel: ReturnType<typeof useKindLabel>;
  copied: boolean;
  failed: boolean;
  onCopy: () => void;
}

/** The analysis, when it ran and for how long, and the output folder with a copy button. */
function RunFacts({ job, tool, path, now, kindLabel, copied, failed, onCopy }: RunFactsProps) {
  return (
    <dl className={s.facts}>
      {tool && (
        <div>
          <dt>Analysis</dt>
          <dd>{kindLabel(tool)}</dd>
        </div>
      )}
      {job && (
        <div>
          <dt>Started</dt>
          <dd>{fmtWhen(job.started ?? job.created)}</dd>
        </div>
      )}
      {job && job.started !== null && (
        <div>
          <dt>{isActive(job.status) ? "Running for" : "Took"}</dt>
          <dd className={s.num}>{durationText(job, now)}</dd>
        </div>
      )}
      <div className={s.pathFact}>
        <dt>Output folder</dt>
        <dd className={s.path}>
          <span title={path}>{path}</span>
          <IconButton
            size="sm"
            label={copied ? "Copied" : failed ? "Copy failed: select the path and copy it by hand" : "Copy folder path"}
            icon={copied ? <Check size={13} strokeWidth={1.75} /> : <Copy size={13} strokeWidth={1.75} />}
            onClick={onCopy}
          />
        </dd>
      </div>
    </dl>
  );
}

/** The open results tab, kept in the URL as ?tab=. */
function useResultTab(): [Tab, (t: Tab) => void] {
  const [params, setParams] = useSearchParams();
  const asked = params.get("tab") as Tab | null;
  const tab: Tab = asked && TABS.includes(asked) ? asked : "summary";
  const setTab = (t: Tab) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.set("tab", t);
        return next;
      },
      { replace: true },
    );
  return [tab, setTab];
}

function Finished({ run, tool, command }: { run: Run; tool: AnalysisId | null; command: CommandId | null }) {
  const [tab, setTab] = useResultTab();
  const tables = run.files.filter((f) => f.kind === "table");
  const figures = run.files.filter((f) => f.kind === "image" || f.kind === "pdf");

  if (run.files.length === 0) {
    return <EmptyState title="This folder is empty">The run wrote no files here. It may have stopped before writing its outputs.</EmptyState>;
  }

  return (
    <>
      <RunNotices run={run} />
      <FailuresNotice run={run} tool={tool} className={s.pad} />
      <Tabs
        label="Result views"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "summary", label: "Summary" },
          { value: "tables", label: <TabLabel text="Tables" count={tables.length} /> },
          { value: "figures", label: <TabLabel text="Figures" count={figures.length} /> },
          { value: "record", label: "Record" },
        ]}
      />
      <div className={s.tabBody} role="tabpanel" aria-label={tab}>
        {tab === "summary" && (command ? <CommandSummary run={run} tool={command} /> : <SummaryTab run={run} tool={tool} onShowTables={() => setTab("tables")} />)}
        {tab === "tables" && <TablesTab files={tables} tool={tool} />}
        {tab === "figures" && <FiguresTab files={figures} names={sampleNames(run.config)} />}
        {tab === "record" && <RecordTab run={run} />}
      </div>
    </>
  );
}

/** Warnings above the tabs: a cut-short file list, an unreadable record, a run that did not finish. */
function RunNotices({ run }: { run: Run }) {
  // Newer servers may add these (a long folder listing cut short, an unreadable record).
  const warning = run.warning || null;
  return (
    <>
      {run.truncated === true && (
        <div className={s.pad}>
          <Notice tone="warn" title="Not every file is listed">
            This folder holds more files than FluoroStats lists at once, so the first {run.files.length} are shown. Open the folder
            on disk to see the rest.
          </Notice>
        </div>
      )}
      {warning && (
        <div className={s.pad}>
          <Notice tone="warn" title={run.config ? "Check this run's record" : "The run record could not be read"}>
            {warning}
            {run.config ? "" : " The tables and figures are shown, but the settings that made them are unknown."}
          </Notice>
        </div>
      )}
      {run.config && run.config.status !== undefined && run.config.status !== "complete" && (
        <div className={s.pad}>
          <Notice tone="warn" title="This run did not finish">
            Its record is marked “{String(run.config.status)}”, so some outputs may be missing or from an earlier run.
          </Notice>
        </div>
      )}
    </>
  );
}

function TabLabel({ text, count }: { text: string; count: number }) {
  return (
    <span className={s.tabLabel}>
      {text}
      <span className={s.count}>{count}</span>
    </span>
  );
}
