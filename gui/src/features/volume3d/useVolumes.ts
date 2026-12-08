import { useMemo } from "react";
import { useQueries, useQuery, type UseQueryResult } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Mesh, VolumeData } from "@/api/types";

/** The drawn channels' volumes at ``maxDim``. While a new quality level streams
    in, the previous level of the same stack and channel stays on screen. */
export function useVolumes(path: string, channels: number[], maxDim: number) {
  const results = useQueries({
    queries: channels.map((ch) => ({
      queryKey: ["volume3d", path, ch, maxDim] as const,
      queryFn: () => api.volume(path, ch, maxDim),
      staleTime: Infinity,
      gcTime: 15_000, // volumes are large: keep only what is on screen for long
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
    error: results.find((r) => r.error)?.error ?? null,
    retry: () => results.forEach((r) => r.error && r.refetch()),
  };
}

/** The isosurface of what a preview found, when it should be drawn. */
export function useFoundMesh(previewId: string | null) {
  return useQuery<Mesh>({
    queryKey: ["volume3d-mesh", previewId],
    queryFn: () => api.mesh(previewId!),
    enabled: !!previewId,
    staleTime: Infinity,
    gcTime: 15_000,
  });
}

/** What the found-structures overlay is doing, for the settings panel (null when it is not shown). */
export function useFoundStatus(showFound: boolean, mesh: Pick<UseQueryResult<Mesh>, "isError" | "data">) {
  return useMemo(() => {
    if (!showFound) return null;
    if (mesh.isError) return { state: "error" as const, message: "The surface could not be built. Run the preview again." };
    if (!mesh.data) return { state: "loading" as const };
    return { state: mesh.data.indices.length > 0 ? ("ready" as const) : ("empty" as const) };
  }, [showFound, mesh.isError, mesh.data]);
}
