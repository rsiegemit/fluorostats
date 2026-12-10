import { useMemo } from "react";
import type { Analysis } from "@/api/types";
import { defaultValues } from "@/components";
import { defaultAnalysis } from "@/lib/defaultAnalysis";
import { isManifestKind } from "./manifest";
import type { ExperimentSetup } from "./useExperimentSetup";

/** The analysis being set up and its settings: the user's overrides over the analysis's defaults. */
export function useAnalysisChoice(analyses: Analysis[], { analysisId, overrides, setOverrides }: ExperimentSetup) {
  const analysis = analyses.find((a) => a.id === analysisId) ?? defaultAnalysis(analyses);
  const kind = analysis?.id ?? null;
  const manifestKind = kind && isManifestKind(kind) ? kind : null;
  const blanksUsed = analysis?.uses_blank ?? true;

  const params = useMemo(() => analysis?.params ?? [], [analysis]);
  const settings = useMemo(() => ({ ...defaultValues(params), ...(kind ? overrides[kind] : {}) }), [params, overrides, kind]);
  const setSetting = (name: string, value: unknown) => kind && setOverrides((o) => ({ ...o, [kind]: { ...o[kind], [name]: value } }));

  const resetSettings = () => kind && setOverrides((o) => ({ ...o, [kind]: {} }));

  return { analysis, kind, manifestKind, blanksUsed, params, settings, setSetting, resetSettings };
}
