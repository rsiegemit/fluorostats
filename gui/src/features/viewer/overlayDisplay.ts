import type { Overlay } from "@/app/store";

/** What the overlay shows, in words: its own label, else the analysis's name (from `useKindLabel`). */
export function overlayName(overlay: Pick<Overlay, "label" | "analysis">, kindLabel: (kind: string) => string): string {
  return overlay.label?.trim() || kindLabel(overlay.analysis);
}

/** The overlay's opacity in [0, 1] (absent means fully opaque). */
export const overlayOpacity = (overlay: Pick<Overlay, "opacity"> | null): number =>
  Math.min(1, Math.max(0, overlay?.opacity ?? 1));
