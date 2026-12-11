import { useEffect, useState } from "react";
import type { AnalysisId, Param } from "@/api/types";
import { changeSentence, type Snapshot } from "./changeSentence";
import { liveReadout } from "./labels";
import type { PreviewRequest } from "./requests";
import { isProfile, type PreviewResult } from "./usePreview";

/** How many results a preview lists: its summary's numbers, or a depth profile's windows and λ. */
const resultCount = (result: PreviewResult) => (isProfile(result.out) ? result.out.windows.length + 1 : Object.values(result.out.summary).filter((v) => typeof v === "number").length);

/** The sentence comparing each new preview with the one before it; null until there are two,
    and again when the stack or analysis changes (the preview then starts with no result). */
export function usePreviewChange(id: AnalysisId, result: PreviewResult | null, request: PreviewRequest | null, params: Param[]): string | null {
  const [pair, setPair] = useState<{ prev: Snapshot | null; cur: Snapshot | null }>({ prev: null, cur: null });
  useEffect(() => {
    setPair((p) => (result && request ? { prev: p.cur, cur: { request, rows: liveReadout(id, result.out), results: resultCount(result) } } : { prev: null, cur: null }));
    // a new result always comes with its request; `id` and `params` follow it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);
  return pair.prev && pair.cur ? changeSentence(pair.prev, pair.cur, params) : null;
}
