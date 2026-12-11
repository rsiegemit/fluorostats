import type { Overlay } from "@/app/store";

/** What the overlay shows, in words: its own label, else the analysis's name (from `useKindLabel`). */
export function overlayName(overlay: Pick<Overlay, "label" | "analysis">, kindLabel: (kind: string) => string): string {
  return overlay.label?.trim() || kindLabel(overlay.analysis);
}

/** The overlay's opacity in [0, 1] (absent means fully opaque). */
export const overlayOpacity = (overlay: Pick<Overlay, "opacity"> | null): number =>
  Math.min(1, Math.max(0, overlay?.opacity ?? 1));

/** One class of what an analysis found: its value in the preview's labels (null: every
    structure), its name in a key (null: one class needs no key) and its ink. */
export interface FoundClass {
  label: number | null;
  name: string | null;
  token: "--found" | "--found-2";
}

const ONE_CLASS: FoundClass[] = [{ label: null, name: null, token: "--found" }];
const LIVE_DEAD: FoundClass[] = [
  { label: 1, name: "Live", token: "--found" },
  { label: 2, name: "Dead", token: "--found-2" },
];

/** The classes an overlay draws: live and dead apart for a Live/Dead preview (`preview.py`
    labels them 1 and 2), one class for every other analysis. */
export const foundClasses = (overlay: Pick<Overlay, "analysis">): FoundClass[] => (overlay.analysis === "viability" ? LIVE_DEAD : ONE_CLASS);
