// "Run again" for a run the app closed on: the same analysis and settings, started at once (`POST /jobs/{id}/rerun`).

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import type { Job } from "@/api/types";
import { Button } from "@/components";
import { useDataAsk } from "@/features/commands/useDataAsk";
import { runErrorWords } from "@/features/experiment/runErrors";
import { runningHref } from "@/features/experiment/useSubmitRun";

/** The button, its question when the run would write into a data folder, and why it did not start. */
export function RunAgain({ job }: { job: Job }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { attempt, asking } = useDataAsk((e) => setError(`The run did not start again: ${runErrorWords(e instanceof Error ? e.message : String(e))}`.replace(/([^.!?])$/, "$1.")));
  const again = async () => {
    setBusy(true);
    setError(null);
    await attempt(async (answer) => {
      const next = await api.rerunJob(job.id, [], {}, undefined, answer);
      void queryClient.invalidateQueries({ queryKey: keys.jobs });
      navigate(runningHref(next.id));
    });
    setBusy(false);
  };
  return (
    <>
      <Button variant="primary" size="sm" loading={busy} onClick={() => void again()}>
        Run again
      </Button>
      {asking}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
