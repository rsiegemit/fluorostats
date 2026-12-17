import type { Analysis } from "@/api/types";
import { useAnalyses } from "@/api/hooks";
import type { Overlay } from "@/app/store";
import type { FoundToken } from "@/features/volume3d/renderer";

/** What the overlay shows, in words: its own label, else the analysis's name (from `useKindLabel`). */
export function overlayName(overlay: Pick<Overlay, "label" | "analysis">, kindLabel: (kind: string) => string): string {
  return overlay.label?.trim() || kindLabel(overlay.analysis);
}

/** Whether the overlay shows each counted object in its own ink: the preview counted some, and the user has not chosen
    to see everything found in one ink instead. */
export const showsObjects = (overlay: Pick<Overlay, "objects" | "show"> | null): boolean => !!overlay?.objects && overlay.show !== "found";

/** The object inks' tokens, in the order the server numbers them (colors.py OBJECT_COLORS). */
export const OBJECT_TOKENS = ["--object-1", "--object-2", "--object-3", "--object-4", "--object-5"] as const;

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

/** A class the catalog says an analysis's preview outlines (`Analysis.found_classes`). */
type FoundClassName = NonNullable<Analysis["found_classes"]>[number];

const ONE_CLASS: FoundClass[] = [{ label: null, name: null, token: "--found" }];
// Live in the pale green ink and dead in the magenta, as the live and dead dyes glow (calcein
// green, EthD/PI red) and as the saved projections draw them (colors.py LIVE_RGB / DEAD_RGB).
const CLASS: Record<FoundClassName, Pick<FoundClass, "name" | "token">> = {
  found: { name: "Found", token: "--found" },
  live: { name: "Live", token: "--found-2" },
  dead: { name: "Dead", token: "--found" },
};
// one list per set of classes, so a component's effects see the same classes as the same list
const lists = new Map<string, FoundClass[]>();

/** The classes an overlay draws, from the catalog's `found_classes` in the overlay's order: one
    class, unnamed, when the analysis outlines one (or the catalog has not said); else each class
    apart (`preview.py` labels them as bits, 1, 2, …; a surface of one class takes every voxel
    with its bit). */
export function foundClasses(classes: readonly FoundClassName[] | undefined): FoundClass[] {
  if (!classes || classes.length < 2) return ONE_CLASS;
  const id = classes.join(",");
  if (!lists.has(id)) lists.set(id, classes.map((c, i) => ({ label: 2 ** i, ...CLASS[c] })));
  return lists.get(id)!;
}

/** The classes the catalog says the overlay's analysis outlines (undefined until it has loaded). */
export function useFoundClassNames(overlay: Pick<Overlay, "analysis"> | null): readonly FoundClassName[] | undefined {
  const { data } = useAnalyses();
  return overlay ? data?.find((a) => a.id === overlay.analysis)?.found_classes : undefined;
}

/** One entry of an outline key: its name and the CSS background of its swatch. */
interface KeyEntry {
  name: string;
  swatch: string;
}

/** The key of a 2D overlay of several classes (none for one class): each class in its ink and,
    for two classes, the pixels in both masks (`preview.py` label 3), which count in both
    coverages, so the overlay draws them in both inks, alternating. */
export const overlayKey = (classes: readonly FoundClassName[] | undefined): KeyEntry[] => {
  const named = foundClasses(classes).filter((c) => c.name);
  if (named.length < 2) return [];
  const [a, b] = named;
  const both = named.length === 2 ? [{ name: "Both", swatch: `conic-gradient(var(${a!.token}) 0 50%, var(${b!.token}) 0)` }] : [];
  return [...named.map((c) => ({ name: c.name!, swatch: `var(${c.token})` })), ...both];
};
