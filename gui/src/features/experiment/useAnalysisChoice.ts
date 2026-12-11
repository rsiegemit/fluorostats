import { useEffect, useMemo } from "react";
import type { Analysis } from "@/api/types";
import { useMeta } from "@/api/hooks";
import { useApp } from "@/app/store";
import { defaultValues } from "@/components";
import { defaultAnalysis } from "@/lib/defaultAnalysis";
import { isGroupedKind, isManifestKind } from "./manifest";
import type { ExperimentSetup } from "./useExperimentSetup";

/**
 * The analysis Experiment opens on before one is chosen, decided once by Explore's rule (`defaultAnalysis`) from the
 * stack at hand (the one tuned on, or open in Explore) and then kept: stacks read later never switch the analysis shown.
 */
function useOpeningAnalysis(analyses: readonly Analysis[], { analysisId, setAnalysisId, tunedOn }: ExperimentSetup) {
  const openStack = useApp((st) => st.stackPath);
  const pending = useApp((st) => !!st.pendingRun);
  const atHand = tunedOn ?? openStack;
  const meta = useMeta(analysisId ? null : atHand);
  const settled = !atHand || !!meta.data || meta.isError;
  const opening = settled && !pending ? defaultAnalysis(analyses, meta.data?.shape[1] ?? null, meta.data?.channels.map((c) => c.name)) : undefined;
  const id = analysisId ? null : (opening?.id ?? null);
  useEffect(() => {
    // an analysis chosen meanwhile (or carried from Explore) is never replaced
    if (id) setAnalysisId((current) => current ?? id);
  }, [id, setAnalysisId]);
  return opening;
}

/** The analysis being set up and its settings: the user's overrides over the analysis's defaults.
    `sheetKind`: the analysis, which always runs on the experiment's conditions (a manifest analysis, or a
    folder analysis given them as `--conditions`); null only until the analyses are loaded. */
export function useAnalysisChoice(analyses: Analysis[], setup: ExperimentSetup) {
  const { analysisId, overrides, setOverrides } = setup;
  const opening = useOpeningAnalysis(analyses, setup);
  const analysis = analyses.find((a) => a.id === analysisId) ?? opening;
  const kind = analysis?.id ?? null;
  const manifestKind = kind && isManifestKind(kind) ? kind : null;
  const sheetKind = manifestKind ?? (kind && isGroupedKind(kind) ? kind : null);
  const blanksUsed = analysis?.uses_blank ?? true;

  const params = useMemo(() => analysis?.params ?? [], [analysis]);
  const settings = useMemo(() => ({ ...defaultValues(params), ...(kind ? overrides[kind] : {}) }), [params, overrides, kind]);
  const setSetting = (name: string, value: unknown) => kind && setOverrides((o) => ({ ...o, [kind]: { ...o[kind], [name]: value } }));

  const resetSettings = () => kind && setOverrides((o) => ({ ...o, [kind]: {} }));

  return { analysis, kind, manifestKind, sheetKind, blanksUsed, params, settings, setSetting, resetSettings };
}
