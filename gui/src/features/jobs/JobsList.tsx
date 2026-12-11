import type { Job } from "@/api/types";
import { EmptyState, Skeleton } from "@/components";
import { resultsHref } from "./jobModel";
import { JobRow } from "./JobRow";
import s from "./JobsIndicator.module.css";
import { APP_NAME } from "@/lib/appName";
import { PLACEHOLDER } from "@/features/results/chartMargins";

interface JobsListProps {
  jobs: Job[];
  loading: boolean;
  failed: boolean;
  /** Seconds since the epoch, for the running jobs' durations. */
  now: number;
  cancelling: Record<string, boolean>;
  cancelError: string | null;
  onCancel: (job: Job) => void;
  onOpen: (path: string) => void;
}

/** The popover's rows, or why there are none yet, and the last cancel failure. */
export function JobsList({ jobs, loading, failed, now, cancelling, cancelError, onCancel, onOpen }: JobsListProps) {
  return (
    <div className={s.list}>
      {loading ? (
        <div className={s.skeletons}>
          <Skeleton height={PLACEHOLDER.jobRow} />
          <Skeleton height={PLACEHOLDER.jobRow} />
          <Skeleton height={PLACEHOLDER.jobRow} />
        </div>
      ) : failed && jobs.length === 0 ? (
        <EmptyState title="Runs could not be loaded">
          The {APP_NAME} server did not answer. Check that it is still running, then reopen this list.
        </EmptyState>
      ) : jobs.length === 0 ? (
        <EmptyState title="No analyses yet">
          Runs you start from Experiment appear here with their progress, and stay listed after they finish.
        </EmptyState>
      ) : (
        <ul className={s.items}>
          {jobs.map((job) => (
            <JobRow
              key={job.id}
              job={job}
              now={now}
              cancelling={!!cancelling[job.id]}
              onCancel={() => onCancel(job)}
              onOpen={() => onOpen(resultsHref(job.id))}
            />
          ))}
        </ul>
      )}
      {cancelError && (
        <p className={s.error} role="alert">
          {cancelError}
        </p>
      )}
    </div>
  );
}
