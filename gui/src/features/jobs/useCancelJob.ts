import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import type { Job } from "@/api/types";
import { upsertJob } from "./jobModel";

/** Cancelling jobs from the list: which are being cancelled, and why the last attempt failed. */
export function useCancelJob() {
  const queryClient = useQueryClient();
  const [cancelling, setCancelling] = useState<Record<string, boolean>>({});
  const [cancelError, setCancelError] = useState<string | null>(null);

  const cancel = useCallback(
    async (job: Job) => {
      setCancelling((c) => ({ ...c, [job.id]: true }));
      setCancelError(null);
      try {
        const updated = await api.cancelJob(job.id);
        queryClient.setQueryData<Job[]>(keys.jobs, (old) => upsertJob(old, updated));
      } catch (e) {
        setCancelError(`Could not cancel “${job.label}”: ${e instanceof Error ? e.message : String(e)}. Try again.`);
      } finally {
        setCancelling((c) => ({ ...c, [job.id]: false }));
      }
    },
    [queryClient],
  );

  return { cancelling, cancelError, cancel };
}
