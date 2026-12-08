import { useCallback } from "react";
import { useAnalyses } from "@/api/hooks";
import { kindLabel } from "./jobModel";

/** `kindLabel` bound to the analysis catalog, so every view uses the picker's titles. */
export function useKindLabel(): (kind: string | null | undefined) => string {
  const { data } = useAnalyses();
  return useCallback((kind: string | null | undefined) => kindLabel(kind, data), [data]);
}
