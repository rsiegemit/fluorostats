import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys, useFit } from "@/api/hooks";
import { type Param, ROLE } from "@/api/types";
import type { SettingValues } from "@/components";
import { fieldOf, narrowest, scaledNote, wideStructureNote } from "@/lib/domainScale";
import type { Draft } from "./draft";
import { fitFailure, setKeys } from "./useDepthWindows";

/**
 * A "Bright regions in a material" experiment's settings with its structure sizes fitted to its counted stacks' narrowest
 * field and coarsest pixel by the engine's rule (`api.fit`, as the command line fits them), and `notes`: that they were
 * fitted, or that the smallest structure is wider than the field. Sizes the user set (`overrides`) are kept as set. Any
 * other analysis's settings as they are; the stacks' metadata is asked for only for this one, of its readable stacks, and
 * the sizes stay the catalog's until each has been read and the fit is back. A fit that failed even asked again is `fitError`
 * (why, and what to do) and holds Run, `refit` asking again: never the catalog's sizes on stacks they were not fitted to.
 */
export function useFieldScale(
  settings: SettingValues,
  draft: Draft,
  readable: ReadonlySet<string>,
  domains: boolean,
  overrides: SettingValues | undefined,
  params: readonly Param[],
): { settings: SettingValues; notes: string[]; pending: boolean; fitError: string | null; refit: () => void } {
  // only stacks the server has read: never asked of a file it cannot read
  const paths = domains ? draft.conditions.flatMap((c) => c.stacks.filter((st) => st.role === ROLE.primary && readable.has(st.path)).map((st) => st.path)) : [];
  const metas = useQueries({ queries: paths.map((p) => ({ queryKey: keys.meta(p), queryFn: () => api.meta(p), staleTime: Infinity })) });
  const settled = paths.length > 0 && metas.every((m) => m.data || m.isError);
  const layouts = settled ? metas.flatMap((m) => (m.data ? [{ shape: m.data.shape, voxel_size_um: m.data.voxel_size_um }] : [])) : [];
  const fit = useFit(settings, layouts.length ? layouts : null, setKeys(overrides));
  // the sizes the fit changed over the settings, so the same settings come back while nothing changed
  const fitted = useMemo(() => {
    const out = fit.data?.values ?? settings;
    const changed = Object.keys(out).filter((k) => JSON.stringify(out[k]) !== JSON.stringify(settings[k]));
    return changed.length ? { ...settings, ...Object.fromEntries(changed.map((k) => [k, out[k]])) } : settings;
  }, [fit.data, settings]);
  const geometry = settled ? narrowest(metas.map((m) => (m.data ? fieldOf(m.data) : null))) : null;
  const label = params.find((p) => p.name === "min_diameter_um")?.label ?? "Smallest structure";
  const notes = [scaledNote(settings, fitted, geometry, label), wideStructureNote(fitted, geometry, label)].filter((n): n is string => n !== null);
  // Run waits for the fit, never running the catalog's sizes on stacks they do not suit
  const pending = paths.length > 0 && (!settled || (layouts.length > 0 && !fit.data && !fit.isError));
  return { settings: fitted, notes, pending, fitError: fit.isError ? fitFailure("structure sizes", fit.error) : null, refit: () => void fit.refetch() };
}
