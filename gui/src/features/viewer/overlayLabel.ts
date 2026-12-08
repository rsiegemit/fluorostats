import type { Overlay } from "@/app/store";
import { kindLabel } from "@/features/jobs/jobModel";

/** What the overlay shows, in words: its own label, else the analysis's plain name. */
export function overlayLabel(overlay: Pick<Overlay, "label" | "analysis">): string {
  return overlay.label?.trim() || kindLabel(overlay.analysis);
}

/** The overlay's opacity in [0, 1] (absent means fully opaque). */
export const overlayOpacity = (overlay: Pick<Overlay, "opacity"> | null): number =>
  Math.min(1, Math.max(0, overlay?.opacity ?? 1));
