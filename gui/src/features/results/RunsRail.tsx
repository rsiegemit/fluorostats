import clsx from "clsx";
import { FolderOpen, FolderSearch, X } from "lucide-react";
import type { Job } from "@/api/types";
import { Badge, Button, EmptyState, IconButton, PanelHeader, Skeleton } from "@/components";
import { fmtWhen, isActive, progress, progressText, statusLabel, statusTone } from "@/features/jobs/jobModel";
import { useKindLabel } from "@/features/jobs/useKindLabel";
import { ProgressLine } from "@/features/jobs/ProgressLine";
import { basename, dirname } from "@/lib/format";
import { FolderPicker } from "./FolderPicker";
import s from "./RunsRail.module.css";

interface Props {
  jobs: Job[];
  loading: boolean;
  failed: boolean;
  folders: string[];
  selectedJob: string | null;
  selectedPath: string | null;
  browsing: boolean;
  onBrowse: (open: boolean) => void;
  onSelect: (next: { job: string } | { path: string }) => void;
  onForget: (path: string) => void;
}

/** The list of runs: this session's jobs, newest first, then folders opened from disk. */
export function RunsRail({ jobs, loading, failed, folders, selectedJob, selectedPath, browsing, onBrowse, onSelect, onForget }: Props) {
  const kindLabel = useKindLabel();
  return (
    <>
      <PanelHeader
        title="Runs"
        actions={
          <IconButton
            size="sm"
            label="Open a results folder"
            active={browsing}
            icon={<FolderSearch size={15} strokeWidth={1.75} />}
            onClick={() => onBrowse(!browsing)}
          />
        }
      />
      {browsing && <FolderPicker onOpen={(path) => onSelect({ path })} onClose={() => onBrowse(false)} />}
      <div className={s.scroll}>
        {loading ? (
          <div className={s.skeletons}>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} height={46} />
            ))}
          </div>
        ) : failed && jobs.length === 0 ? (
          <p className={s.note}>The list of runs could not be loaded. Check that FluoroStats is still running, then reload the page.</p>
        ) : jobs.length === 0 ? (
          <EmptyState title="No runs in this session">Start one from Experiment, or open a results folder below.</EmptyState>
        ) : (
          <ul className={s.list} aria-label="Analyses run here">
            {jobs.map((job) => {
              const on = job.id === selectedJob;
              const p = progress(job);
              return (
                <li key={job.id}>
                  <button
                    type="button"
                    className={clsx(s.run, on && s.on)}
                    aria-current={on ? "true" : undefined}
                    onClick={() => onSelect({ job: job.id })}
                  >
                    <span className={s.row}>
                      <span className={s.name}>{job.label || kindLabel(job.kind)}</span>
                      {job.status !== "succeeded" && <Badge tone={statusTone(job.status)}>{statusLabel(job.status)}</Badge>}
                    </span>
                    <span className={s.meta}>
                      {kindLabel(job.kind)}, {isActive(job.status) ? progressText(job) : fmtWhen(job.created)}
                    </span>
                    {job.status === "running" && <ProgressLine fraction={p.fraction} className={s.bar} />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div className={s.sectionHead}>
          <h3 className={s.sectionTitle}>Opened folders</h3>
        </div>
        {folders.length > 0 && (
          <ul className={s.list} aria-label="Opened results folders">
            {folders.map((path) => {
              const on = path === selectedPath;
              return (
                <li key={path} className={s.folderItem}>
                  <button
                    type="button"
                    className={clsx(s.run, s.folder, on && s.on)}
                    aria-current={on ? "true" : undefined}
                    onClick={() => onSelect({ path })}
                    title={path}
                  >
                    <span className={s.row}>
                      <FolderOpen size={14} strokeWidth={1.75} className={s.folderIcon} aria-hidden="true" />
                      <span className={s.name}>{basename(path)}</span>
                    </span>
                    <span className={s.meta}>{dirname(path)}</span>
                  </button>
                  <IconButton
                    size="sm"
                    className={s.forget}
                    label={`Remove ${basename(path)} from this list`}
                    icon={<X size={13} strokeWidth={1.75} />}
                    onClick={() => onForget(path)}
                  />
                </li>
              );
            })}
          </ul>
        )}
        {!browsing && (
          <div className={s.openRow}>
            <Button variant="ghost" size="sm" icon={<FolderSearch size={14} strokeWidth={1.75} />} onClick={() => onBrowse(true)}>
              Open a results folder…
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
