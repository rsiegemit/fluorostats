import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import type { JobIn } from "@/api/types";

/** Submit a table or stack command as a job and open it in Results (progress shows in Jobs); a refusal is kept as text. */
export function useSubmitCommand(onDone: () => void) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (body: JobIn) => {
    setSubmitting(true);
    setError(null);
    try {
      const job = await api.submitJob(body);
      void queryClient.invalidateQueries({ queryKey: keys.jobs });
      onDone();
      navigate(`/results?job=${encodeURIComponent(job.id)}`);
    } catch (e) {
      setError((e as Error).message);
      setSubmitting(false);
    }
  };

  return { submit, submitting, error };
}
