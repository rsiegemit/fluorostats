// An analysis's one name: the catalog's title, as the analysis picker shows it.

import { useCallback } from "react";
import { useAnalyses } from "@/api/hooks";
import type { Analysis } from "@/api/types";

type Titles = readonly Pick<Analysis, "id" | "title">[];

/** "Find rounded structures" for "domains"; the id itself until the catalog has loaded. */
export function kindLabel(kind: string | null | undefined, catalog?: Titles): string {
  if (!kind) return "Analysis";
  return catalog?.find((a) => a.id === kind)?.title ?? kind;
}

/** `kindLabel` bound to the analysis catalog. */
export function useKindLabel(): (kind: string | null | undefined) => string {
  const { data } = useAnalyses();
  return useCallback((kind: string | null | undefined) => kindLabel(kind, data), [data]);
}
