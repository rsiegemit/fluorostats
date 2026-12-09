import { useEffect, useMemo } from "react";
import { api } from "@/api/client";
import type { Axis, StackMeta } from "@/api/types";
import { CHANNEL_COLORS, useApp, type ChannelDisplay } from "@/app/store";
import type { Layout } from "./layout";
import { hexToRgb } from "@/lib/color";
import { axisLength, type ChannelLook } from "./maths";
import { prefetch, usePlanes, type Plane, type PlanesState } from "./planes";

const ids = new WeakMap<Plane, number>();
let nextId = 1;
/** A stable number per decoded plane object (0 for none). */
function planeId(p: Plane | null): number {
  if (!p) return 0;
  let id = ids.get(p);
  if (!id) {
    id = nextId++;
    ids.set(p, id);
  }
  return id;
}

export const lookOf = (c: ChannelDisplay): ChannelLook | null =>
  c.visible ? { min: c.min, max: c.max, gamma: c.gamma, rgb: hexToRgb(CHANNEL_COLORS[c.color]) } : null;

function planeUrls(meta: StackMeta, layout: Layout, channels: ChannelDisplay[], index: Record<Axis, number>, mip: boolean) {
  return layout.panes.flatMap((p) =>
    channels.map((c, ch) => {
      if (!c.visible) return null;
      return mip ? api.mipUrl(meta.path, ch, p.axis) : api.planeUrl(meta.path, ch, p.axis, index[p.axis]);
    }),
  );
}

interface Options {
  meta: StackMeta;
  layout: Layout;
  mip: boolean;
  ortho: boolean;
  onStatus: (st: Pick<PlanesState, "loading" | "error">) => void;
}

/** Warm the cache with the neighbouring planes along the stepping axis. */
function usePrefetchNeighbours({ meta, layout, mip, ortho, loading }: Omit<Options, "onStatus"> & { loading: boolean }) {
  const channels = useApp((st) => st.channels);
  const index = useApp((st) => st.index);
  const stepAxis: Axis = ortho ? "z" : layout.panes[0]!.axis;
  const stepIndex = index[stepAxis];
  useEffect(() => {
    if (loading || mip) return;
    const n = axisLength(meta.shape, stepAxis);
    const near = [1, -1, 2, -2, 3, -3, 4, -4].map((d) => stepIndex + d).filter((i) => i >= 0 && i < n);
    prefetch(
      near.flatMap((i) => channels.flatMap((c, ch) => (c.visible ? [api.planeUrl(meta.path, ch, stepAxis, i)] : []))),
    );
  }, [loading, mip, meta, stepAxis, stepIndex, channels]);
}

/** The decoded planes of every pane (one per channel), the channels' looks, and the loading status reported upward. */
export function useStagePlanes({ meta, layout, mip, ortho, onStatus }: Options) {
  const channels = useApp((st) => st.channels);
  const index = useApp((st) => st.index);
  const urls = planeUrls(meta, layout, channels, index, mip);
  const { planes, loading, error } = usePlanes(urls);
  const nCh = channels.length;
  const looks = useMemo(() => channels.map(lookOf), [channels]);
  // Stable per-pane slices so a pane redraws only when its own planes change.
  const planeKey = planes.map(planeId).join("|");
  const panePlanes = useMemo(
    () => layout.panes.map((_, i) => planes.slice(i * nCh, (i + 1) * nCh)),
    // Keyed by planeKey, not planes: usePlanes returns a new array every render,
    // which would redraw every pane each time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [planeKey, layout, nCh],
  );

  useEffect(() => onStatus({ loading, error }), [loading, error, onStatus]);
  usePrefetchNeighbours({ meta, layout, mip, ortho, loading });

  return { panePlanes, looks };
}
