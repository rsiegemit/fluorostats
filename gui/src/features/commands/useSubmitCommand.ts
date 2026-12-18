import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api, isDataFolderRefusal } from "@/api/client";
import { keys } from "@/api/hooks";
import type { JobIn } from "@/api/types";

/** Submit a table or stack command as a job and open it in Results (progress shows in Jobs); a refusal is kept as text.
    An output folder inside the data it reads is asked about (`ask`, the server's words naming it): `confirm` writes there, `withRuns` with the app's runs. */
export function useSubmitCommand(onDone: () => void) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ text: string; body: JobIn } | null>(null);

  const submit = async (body: JobIn) => {
    setSubmitting(true);
    setError(null);
    setAsk(null);
    try {
      const job = await api.submitJob(body);
      void queryClient.invalidateQueries({ queryKey: keys.jobs });
      onDone();
      navigate(`/results?job=${encodeURIComponent(job.id)}`);
    } catch (e) {
      if (isDataFolderRefusal(e)) setAsk({ text: e.message, body });
      else setError(e instanceof Error ? e.message : String(e));
      setSubmitting(false);
    }
  };

  // the two answers: that very folder, agreed; or none, with the app's runs
  const confirm = async () => {
    if (ask) await submit({ ...ask.body, confirm_output: ask.body.output_dir ?? null });
  };
  const withRuns = async () => {
    if (ask) await submit({ ...ask.body, output_dir: null });
  };

  return { submit, submitting, error, ask: ask?.text ?? null, confirm, withRuns, dismiss: () => setAsk(null) };
}
