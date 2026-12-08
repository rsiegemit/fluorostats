// The canvas legend for a preview overlay: what is drawn, with the settings
// that shape it most, in the words the settings form uses.

import type { Param } from "@/api/types";
import { ANALYSES } from "@/lib/analyses";
import type { PreviewRequest } from "./requests";

/** "Rounded structures (1.5×, ≥ 20 µm)" or "Segmented signal (Otsu × 0.9)"; null for previews without an overlay. */
export function overlayLabel(req: PreviewRequest, params: readonly Param[]): string | null {
  return ANALYSES[req.kind].overlay?.(req.body, params) ?? null;
}
