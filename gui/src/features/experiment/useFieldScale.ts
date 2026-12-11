import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import { type Param, ROLE } from "@/api/types";
import type { SettingValues } from "@/components";
import { fieldOf, narrowest, scaledNote, wideStructureNote, withFieldScale } from "@/lib/domainScale";
import type { Draft } from "./model";

/**
 * A "Bright regions in a material" experiment's settings with its structure sizes fitted to its counted stacks' narrowest
 * field and coarsest pixel (`withFieldScale`), and `notes`: that they were fitted, or that the smallest structure is wider
 * than the field. Sizes the user set (`overrides`) are kept as set. Any other analysis's settings as they are; the stacks'
 * metadata is asked for only for this one, of its readable stacks, and the sizes stay the catalog's until each has been read.
 */
export function useFieldScale(
  settings: SettingValues,
  draft: Draft,
  readable: ReadonlySet<string>,
  domains: boolean,
  overrides: SettingValues | undefined,
  params: readonly Param[],
): { settings: SettingValues; notes: string[] } {
  // only stacks the server has read: never asked of a file it cannot read
  const paths = domains ? draft.conditions.flatMap((c) => c.stacks.filter((st) => st.role === ROLE.primary && readable.has(st.path)).map((st) => st.path)) : [];
  const metas = useQueries({ queries: paths.map((p) => ({ queryKey: keys.meta(p), queryFn: () => api.meta(p), staleTime: Infinity })) });
  const settled = paths.length > 0 && metas.every((m) => m.data || m.isError);
  const geometry = settled ? narrowest(metas.map((m) => (m.data ? fieldOf(m.data) : null))) : null;
  // by its numbers, so a new geometry object each render keeps the same settings
  const [fieldUm, fieldPx, pixelUm] = geometry ? [geometry.fieldUm, geometry.fieldPx, geometry.pixelUm] : [0, 0, 0];
  const fitted = useMemo(() => withFieldScale(settings, fieldUm > 0 ? { fieldUm, fieldPx, pixelUm } : null, overrides), [settings, fieldUm, fieldPx, pixelUm, overrides]);
  const label = params.find((p) => p.name === "min_diameter_um")?.label ?? "Smallest structure";
  const notes = [scaledNote(settings, fitted, geometry, label), wideStructureNote(fitted, geometry, label)].filter((n): n is string => n !== null);
  return { settings: fitted, notes };
}
