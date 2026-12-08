import { useCallback, useEffect, useRef } from "react";
import type { AnalysisId } from "@/api/types";
import { useApp } from "@/app/store";
import { overlayLabel } from "./overlayLabel";
import type { PreviewRequest } from "./requests";
import { usePreview, type PreviewResult } from "./usePreview";

/**
 * The live preview of `request`, with the viewer's overlay following it: a
 * domains or quant3d result becomes the overlay, and a different analysis
 * clears the one the previous analysis left.
 */
export function useAnalysisPreview(request: PreviewRequest | null, scope: string, id: AnalysisId) {
  const setOverlay = useApp((st) => st.setOverlay);
  const onResult = useCallback(
    (r: PreviewResult, req: PreviewRequest) => {
      if (r.kind !== "domains" && r.kind !== "quant3d") return;
      // Keep the user's Display choices (shown, opacity) while the same analysis
      // re-previews; a new analysis or stack clears the overlay first, so they reset.
      const prev = useApp.getState().overlay;
      const same = prev?.analysis === r.kind ? prev : null;
      setOverlay({ previewId: r.out.id, analysis: r.kind, scale: r.out.scale, visible: same?.visible ?? true, ...(same?.opacity !== undefined && { opacity: same.opacity }), label: overlayLabel(req) ?? undefined });
    },
    [setOverlay],
  );
  const preview = usePreview(request, scope, onResult);

  // A different analysis: the old overlay no longer describes anything (opening a stack clears it already).
  const lastId = useRef<AnalysisId>(id);
  useEffect(() => {
    if (lastId.current !== id) setOverlay(null);
    lastId.current = id;
  }, [id, setOverlay]);

  return preview;
}
