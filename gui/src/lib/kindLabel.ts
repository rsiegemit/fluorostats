// An analysis's or command's one name: the catalog's title, as the analysis picker shows it.

import { useCallback, useMemo } from "react";
import { useAnalyses, useCommandCatalog } from "@/api/hooks";

type Titles = readonly { id: string; title: string }[];

/** "Bright regions in a material" for "domains"; the id itself until the catalog has loaded. */
export function kindLabel(kind: string | null | undefined, catalog?: Titles): string {
  if (!kind) return "Analysis";
  return catalog?.find((a) => a.id === kind)?.title ?? kind;
}

/** `kindLabel` bound to the analysis and command catalogs. */
export function useKindLabel(): (kind: string | null | undefined) => string {
  const { data: analyses } = useAnalyses();
  const { data: commands } = useCommandCatalog();
  const titles = useMemo(() => [...(analyses ?? []), ...(commands ?? [])], [analyses, commands]);
  return useCallback((kind: string | null | undefined) => kindLabel(kind, titles), [titles]);
}
