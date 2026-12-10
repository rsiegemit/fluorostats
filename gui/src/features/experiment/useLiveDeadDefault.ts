import { useEffect } from "react";
import type { Analysis, AnalysisId } from "@/api/types";
import { namesLiveDead } from "@/lib/liveDeadDyes";

/** Before an analysis is chosen, stacks whose channels are named for a live and a dead dye (Alexa Fluor 488 and PI) choose Live/Dead. */
export function useLiveDeadDefault(analysisId: AnalysisId | null, setAnalysisId: (id: AnalysisId) => void, channelNames: readonly string[], analyses: readonly Analysis[]) {
  const liveDeadNames = namesLiveDead(channelNames);
  useEffect(() => {
    if (!analysisId && liveDeadNames && analyses.some((a) => a.id === "viability")) setAnalysisId("viability");
  }, [analysisId, liveDeadNames, analyses, setAnalysisId]);
}
