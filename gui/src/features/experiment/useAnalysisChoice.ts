import { useMemo } from "react";
import type { Analysis } from "@/api/types";
import { defaultValues } from "@/components";
import { defaultAnalysis } from "@/lib/defaultAnalysis";
import { isGroupedKind, isManifestKind } from "./manifest";
import type { ExperimentSetup } from "./useExperimentSetup";

/** The analysis being set up and its settings: the user's overrides over the analysis's defaults.
    `sheetKind`: the analysis when it runs on the experiment's conditions (a manifest analysis, or a
    folder analysis once the experiment has stacks), null when it reads a folder by itself. */
export function useAnalysisChoice(analyses: Analysis[], { analysisId, overrides, setOverrides, draft }: ExperimentSetup) {
  const analysis = analyses.find((a) => a.id === analysisId) ?? defaultAnalysis(analyses);
  const kind = analysis?.id ?? null;
  const manifestKind = kind && isManifestKind(kind) ? kind : null;
  const grouped = !!kind && isGroupedKind(kind) && draft.conditions.some((c) => c.stacks.length > 0);
  const sheetKind = manifestKind ?? (grouped ? kind : null);
  const blanksUsed = analysis?.uses_blank ?? true;

  const params = useMemo(() => analysis?.params ?? [], [analysis]);
  const settings = useMemo(() => ({ ...defaultValues(params), ...(kind ? overrides[kind] : {}) }), [params, overrides, kind]);
  const setSetting = (name: string, value: unknown) => kind && setOverrides((o) => ({ ...o, [kind]: { ...o[kind], [name]: value } }));

  const resetSettings = () => kind && setOverrides((o) => ({ ...o, [kind]: {} }));

  return { analysis, kind, manifestKind, sheetKind, blanksUsed, params, settings, setSetting, resetSettings };
}
