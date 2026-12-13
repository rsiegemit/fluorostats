import { useEffect, useMemo } from "react";
import type { Analysis } from "@/api/types";
import { useApp } from "@/app/store";
import { defaultValues } from "@/components";
import { useDefaultAnalysis } from "@/lib/useDefaultAnalysis";
import { isGroupedAnalysis, isManifestAnalysis } from "./manifest";
import type { ExperimentSetup } from "./useExperimentSetup";

/**
 * The analysis Experiment opens on before one is chosen, decided once by Explore's rule (`defaultAnalysis`) from the
 * stack at hand (the one tuned on, or open in Explore, else the experiment's first stack once it is filled) and then
 * kept: stacks read later never switch the analysis shown. With no stack at hand the general default is shown but not
 * kept, so a dataset filled afterwards (all single 2D images, say) still decides.
 */
function useOpeningAnalysis(analyses: readonly Analysis[], { analysisId, setAnalysisId, tunedOn, draft }: ExperimentSetup) {
  const openStack = useApp((st) => st.stackPath);
  const pending = useApp((st) => !!st.pendingRun);
  const firstFilled = draft.conditions.flatMap((c) => c.stacks)[0]?.path ?? null;
  const atHand = tunedOn ?? openStack ?? firstFilled;
  // Explore's rule and reads, the same hook: planes, channels, and no-dye stacks beside it
  const found = useDefaultAnalysis(analyses, analysisId ? null : atHand).analysis;
  const opening = !pending ? found : undefined;
  const id = analysisId || !atHand ? null : (opening?.id ?? null);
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
  const manifestKind = kind && isManifestAnalysis(analysis) ? kind : null;
  const sheetKind = manifestKind ?? (kind && isGroupedAnalysis(analysis) ? kind : null);
  const blanksUsed = analysis?.uses_blank ?? true;

  const params = useMemo(() => analysis?.params ?? [], [analysis]);
  const settings = useMemo(() => ({ ...defaultValues(params), ...(kind ? overrides[kind] : {}) }), [params, overrides, kind]);
  const setSetting = (name: string, value: unknown) => kind && setOverrides((o) => ({ ...o, [kind]: { ...o[kind], [name]: value } }));

  const resetSettings = () => kind && setOverrides((o) => ({ ...o, [kind]: {} }));

  return { analysis, kind, manifestKind, sheetKind, blanksUsed, params, settings, setSetting, resetSettings };
}
