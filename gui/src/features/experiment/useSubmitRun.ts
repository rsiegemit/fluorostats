import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/api/client";
import { keys } from "@/api/hooks";
import type { AnalysisId, Manifest } from "@/api/types";
import type { SettingValues } from "@/components";
import type { ManifestKind } from "./manifest";
import type { Draft } from "./model";
import { joinPath, outputFolderName } from "./naming";
import { mapProblems } from "./problems";

interface RunRequest {
  kind: AnalysisId | null;
  /** Why the run cannot start; a blocked run does nothing. */
  blocked: string | null;
  manifestKind: ManifestKind | null;
  manifest: Manifest | null;
  title: string;
  outputBase: string | null;
  /** The folder a folder analysis reads. */
  input: string | null;
  settings: SettingValues;
  draft: Draft;
}

/** Submit the run and open its results; a refused run reports the server's problems as text. */
export function useSubmitRun({ kind, blocked, manifestKind, manifest, title, outputBase, input, settings, draft }: RunRequest) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string[]>([]);

  const run = async () => {
    if (!kind || blocked) return;
    setSubmitting(true);
    setSubmitError([]);
    const output_dir = outputBase ? joinPath(outputBase, outputFolderName(kind, new Date())) : null;
    try {
      const job = manifestKind
        ? await api.submitJob({ kind, label: title, manifest, output_dir })
        : await api.submitJob({ kind, label: title, input_dir: input, params: settings, output_dir });
      void queryClient.invalidateQueries({ queryKey: keys.jobs });
      navigate(`/results?job=${encodeURIComponent(job.id)}`);
    } catch (e) {
      setSubmitError(e instanceof ApiError && e.problems.length ? mapProblems(e.problems, draft).map((p) => p.text) : [(e as Error).message]);
      setSubmitting(false);
    }
  };

  return { run, submitting, submitError, clearSubmitError: () => setSubmitError([]) };
}
