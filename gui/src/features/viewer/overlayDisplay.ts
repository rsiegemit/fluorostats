import type { Overlay } from "@/app/store";
import type { FoundToken } from "@/features/volume3d/renderer";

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
  token: FoundToken;
}

const ONE_CLASS: FoundClass[] = [{ label: null, name: null, token: "--found" }];
// Live in the pale green ink and dead in the magenta, as the live and dead dyes glow (calcein
// green, EthD/PI red) and as the saved projections draw them (colors.py LIVE_RGB / DEAD_RGB).
const LIVE_DEAD: FoundClass[] = [
  { label: 1, name: "Live", token: "--found-2" },
  { label: 2, name: "Dead", token: "--found" },
];

/** The classes an overlay draws: live and dead apart for a Live/Dead preview (`preview.py`
    labels them as bits, 1 and 2; a surface of one class takes every voxel with its bit), one
    class for every other analysis. */
export const foundClasses = (overlay: Pick<Overlay, "analysis">): FoundClass[] => (overlay.analysis === "viability" ? LIVE_DEAD : ONE_CLASS);

/** One entry of an outline key: its name and the CSS background of its swatch. */
export interface KeyEntry {
  name: string;
  swatch: string;
}

// A pixel in both masks counts in both coverages, so the overlay draws it in both inks, alternating.
const BOTH: KeyEntry = { name: "Both", swatch: "conic-gradient(var(--found-2) 0 50%, var(--found) 0)" };

/** The key of a 2D overlay of several classes (none for one class): each class in its ink and,
    for Live/Dead, the pixels in both masks (`preview.py` label 3). */
export const overlayKey = (overlay: Pick<Overlay, "analysis">): KeyEntry[] => {
  const named = foundClasses(overlay).filter((c) => c.name);
  if (named.length < 2) return [];
  return [...named.map((c) => ({ name: c.name!, swatch: `var(${c.token})` })), ...(overlay.analysis === "viability" ? [BOTH] : [])];
};
