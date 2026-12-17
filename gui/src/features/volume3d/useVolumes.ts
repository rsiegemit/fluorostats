import { useCallback, useMemo, useState } from "react";
import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Mesh, VolumeData } from "@/api/types";
import type { FoundClass } from "@/features/viewer/overlayDisplay";

/** How long a volume no view shows stays cached: volumes are large, so only what is on screen stays for long. */
const VOLUME_GC_MS = 15_000;

/** Bytes arrived across downloads in flight, re-rendering at most once per whole percent. */
function useByteProgress() {
  const [bytes, setBytes] = useState<Record<string, { loaded: number; total: number | null }>>({});
  const track = useCallback(
    (key: string) => (loaded: number, total: number | null) =>
      setBytes((b) => {
        const was = b[key];
        const step = total ? Math.floor((100 * loaded) / total) : loaded;
        const wasStep = was && total ? Math.floor((100 * was.loaded) / total) : was?.loaded;
        return step === wasStep ? b : { ...b, [key]: { loaded, total } };
      }),
    [],
  );
  /** The share of `keys`' bytes that has arrived; null until every one has reported its size. */
  const fractionOf = (keys: string[]): number | null => {
    const now = keys.map((k) => bytes[k]);
    if (!now.length || now.some((b) => !b || b.total === null)) return null;
    return now.reduce((n, b) => n + b!.loaded, 0) / now.reduce((n, b) => n + b!.total!, 0);
  };
  return { fractionOf, track };
}

/** The drawn channels' volumes at ``maxDim``. While a new quality level streams
    in, the previous level of the same stack and channel stays on screen. */
export function useVolumes(path: string, channels: number[], maxDim: number) {
  const { fractionOf, track } = useByteProgress();
  const keyOf = (ch: number) => `${path}|${ch}|${maxDim}`;
  const results = useQueries({
    queries: channels.map((ch) => ({
      queryKey: ["volume3d", path, ch, maxDim] as const,
      queryFn: () => api.volume(path, ch, maxDim, track(keyOf(ch))),
      staleTime: Infinity,
      gcTime: VOLUME_GC_MS,
      placeholderData: (prev: VolumeData | undefined, prevQuery?: { queryKey: readonly unknown[] }) =>
        prevQuery && prevQuery.queryKey[1] === path && prevQuery.queryKey[2] === ch ? prev : undefined,
    })),
  });
  const data = results.map((r) => r.data);
  const ready = data.every((d): d is VolumeData => !!d);
  return {
    volumes: ready ? (data as VolumeData[]) : null,
    /** Channels still arriving (first load or a new quality level). */
    pending: results.filter((r) => r.isFetching).length,
    /** How much of what is arriving has arrived (0–1), or null when the size is unknown. */
    fraction: results.some((r) => r.isFetching) ? fractionOf(channels.map(keyOf)) : null,
    error: results.find((r) => r.error)?.error ?? null,
    retry: () => results.forEach((r) => r.error && r.refetch()),
  };
}

/** The isosurfaces of what a preview found, one per class (live and dead apart), or of the objects it counted, each
    vertex in its object's ink (`objects`), when they should be drawn. */
export function useFoundMesh(previewId: string | null, classes: readonly FoundClass[], objects = false): Pick<UseQueryResult<Mesh[]>, "isError" | "data"> {
  return useQueries({
    queries: classes.map((c) => ({
      queryKey: ["volume3d-mesh", previewId, c.label, objects],
      queryFn: () => api.mesh(previewId!, undefined, c.label, objects),
      enabled: !!previewId,
      staleTime: Infinity,
      gcTime: VOLUME_GC_MS,
    })),
    combine: combineMeshes,
  });
}

/** Every class's surface once all have arrived (the same array until one changes, so the renderer redraws only then). */
const combineMeshes = (results: UseQueryResult<Mesh>[]) => ({
  isError: results.some((r) => r.isError),
  data: results.every((r) => !!r.data) ? results.map((r) => r.data!) : undefined,
});

/** What the found-structures overlay is doing, for the settings panel (null when it is not shown). */
export function useFoundStatus(showFound: boolean, mesh: Pick<UseQueryResult<Mesh[]>, "isError" | "data">) {
  return useMemo(() => {
    if (!showFound) return null;
    if (mesh.isError) return { state: "error" as const, message: "The surface could not be built. Run the preview again." };
    if (!mesh.data) return { state: "loading" as const };
    return { state: mesh.data.some((m) => m.indices.length > 0) ? ("ready" as const) : ("empty" as const) };
  }, [showFound, mesh.isError, mesh.data]);
}
