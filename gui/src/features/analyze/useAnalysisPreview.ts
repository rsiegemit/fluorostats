import { useCallback, useEffect, useRef } from "react";
import type { Analysis, AnalysisId } from "@/api/types";
import { useApp } from "@/app/store";
import { profileSignal } from "@/features/viewer/depthColumnModel";
import { overlayLabel } from "./overlayLabel";
import type { PreviewRequest } from "./requests";
import { isProfile, usePreview, type PreviewResult } from "./usePreview";

/**
 * The live preview of `request`, with the viewer's overlay following it: what a
 * preview found becomes the overlay, and a different analysis clears the one the
 * previous analysis left. `guess`: how long it should take (s), before any was timed.
 */
export function useAnalysisPreview(request: PreviewRequest | null, scope: string, analysis: Analysis, guess: number | null = null) {
  const setOverlay = useApp((st) => st.setOverlay);
  const setSignal = useApp((st) => st.setSignal);
  const params = analysis.params;
  const onResult = useCallback(
    (r: PreviewResult, req: PreviewRequest) => {
      // a depth preview draws no image: its profile goes to the depth column beside the image
      if (isProfile(r.out)) return setSignal(profileSignal(r.out.profile));
      // Keep the user's Display choices (shown, opacity) while the same analysis
      // re-previews; a new analysis or stack clears the overlay first, so they reset.
      const prev = useApp.getState().overlay;
      const same = prev?.analysis === r.kind ? prev : null;
      setOverlay({ previewId: r.out.id, analysis: r.kind, scale: r.out.scale, visible: same?.visible ?? true, ...(same?.opacity !== undefined && { opacity: same.opacity }), label: overlayLabel(req, params) ?? undefined, perSlice: r.out.per_slice });
    },
    [setOverlay, setSignal, params],
  );
  const preview = usePreview(request, scope, onResult, guess);

  // A different analysis: the old overlay no longer describes anything (opening a stack clears it already).
  const id = analysis.id;
  const lastId = useRef<AnalysisId>(id);
  useEffect(() => {
    if (lastId.current !== id) {
      setOverlay(null);
      setSignal(null);
    }
    lastId.current = id;
  }, [id, setOverlay, setSignal]);

  return preview;
}
