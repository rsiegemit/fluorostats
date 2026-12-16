import { useEffect, useMemo } from "react";
import type { Analysis } from "@/api/types";
import { useApp } from "@/app/store";
import { defaultValues } from "@/components";
import { basename } from "@/lib/format";
import { useDefaultAnalysis } from "./useDefaultAnalysis";
import { isGroupedAnalysis, isManifestAnalysis } from "./manifest";
import type { ExperimentSetup } from "./useExperimentSetup";

/**
 * The analysis Experiment opens on before one is chosen, decided once by Explore's rule (`defaultAnalysis`) from the
 * stack at hand (the one tuned on, or open in Explore) and then kept: stacks read later never switch the analysis shown.
 * With neither, the experiment's first stack once it is filled decides by the same rule (a folder of single 2D images
 * opens on the general analysis of 2D images, one named for a live and a dead dye on Live/Dead, a one-channel z-stack
 * with a no-dye stack in its folder on Dye penetration with depth); until then none is shown (`settling`: the general
 * default flashed first, with the blanks it leaves out, r33 real-data F1).
 */
function useOpeningAnalysis(analyses: readonly Analysis[], { analysisId, setAnalysisId, tunedOn, draft, elsewhere }: ExperimentSetup) {
  const openStack = useApp((st) => st.stackPath);
  const pending = useApp((st) => !!st.pendingRun);
  // the stack open in Explore, of another dataset than the experiment's, decides nothing of it: not before the question
  // "Start from …" is answered, and not after "Keep this one" (the experiment's own first stack decides, below)
  const atHand = tunedOn ?? (elsewhere ? null : openStack);
  // Explore's rule and reads, the same hook: planes, channels, and no-dye stacks beside it
  const found = useDefaultAnalysis(analyses, analysisId ? null : atHand).analysis;
  const filled = !atHand && !analysisId ? (draft.conditions.flatMap((c) => c.stacks)[0]?.path ?? null) : null;
  // the same rule and reads as Explore's for that stack, its folder's blank-named stacks included (r31 real-data G1)
  const forFilled = useDefaultAnalysis(analyses, filled);
  const settling = !!filled && !forFilled.settled;
  const byPlanes = filled ? forFilled.analysis : undefined;
  const opening = !pending ? (filled ? byPlanes : found) : undefined;
  const id = analysisId || !(atHand || byPlanes) ? null : (opening?.id ?? null);
  useEffect(() => {
    // an analysis chosen meanwhile (or carried from Explore) is never replaced
    if (id) setAnalysisId((current) => current ?? id);
  }, [id, setAnalysisId]);
  // `general`: what a fill made meanwhile is read for, so nothing is filled again until the first stack has decided
  return { opening, settling, general: found };
}

/** The analysis being set up and its settings: the user's overrides over the analysis's defaults.
    `sheetKind`: the analysis, which always runs on the experiment's conditions (a manifest analysis, or a
    folder analysis given them as `--conditions`); null only until the analyses are loaded. */
export function useAnalysisChoice(analyses: Analysis[], setup: ExperimentSetup) {
  const { analysisId, overrides, setOverrides } = setup;
  const { opening, settling, general } = useOpeningAnalysis(analyses, setup);
  const analysis = analyses.find((a) => a.id === analysisId) ?? opening;
  // while the first stack of a filled folder decides the analysis, the fill's own "Reading…" holds: nothing shown that would then switch (r33 real-data F1)
  const loading = setup.loading ?? (settling ? `Reading ${basename(setup.inputDir ?? setup.draft.folder ?? "")}…` : null);
  const kind = analysis?.id ?? null;
  const manifestKind = kind && isManifestAnalysis(analysis) ? kind : null;
  const sheetKind = manifestKind ?? (kind && isGroupedAnalysis(analysis) ? kind : null);
  const blanksUsed = (settling ? general : analysis)?.uses_blank ?? true;

  const params = useMemo(() => analysis?.params ?? [], [analysis]);
  const settings = useMemo(() => ({ ...defaultValues(params), ...(kind ? overrides[kind] : {}) }), [params, overrides, kind]);
  const setSetting = (name: string, value: unknown) => kind && setOverrides((o) => ({ ...o, [kind]: { ...o[kind], [name]: value } }));

  const resetSettings = () => kind && setOverrides((o) => ({ ...o, [kind]: {} }));

  return { analysis, loading, kind, manifestKind, sheetKind, blanksUsed, params, settings, setSetting, resetSettings };
}
