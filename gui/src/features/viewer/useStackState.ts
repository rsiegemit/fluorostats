import { useEffect, useRef } from "react";
import type { Axis, StackMeta } from "@/api/types";
import { defaultChannels, useApp, type ViewMode } from "@/app/store";
import { peakPlane } from "./depthColumnModel";

/** The view mode and plane, with a single-plane (flat) stack pinned to the XY slice view. */
export function useViewMode(flat: boolean) {
  const storeMode = useApp((st) => st.viewMode);
  const setMode = useApp((st) => st.setViewMode);
  const storeAxis = useApp((st) => st.axis);
  const setAxis = useApp((st) => st.setAxis);
  const mode: ViewMode = flat ? "slice" : storeMode;
  const axis: Axis = flat ? "z" : storeAxis;
  return { mode, axis, setMode, setAxis };
}

/** On open: one display setting per channel, every index in the middle. */
export function useOpenDefaults(meta: StackMeta) {
  const setChannels = useApp((st) => st.setChannels);
  const setIndex = useApp((st) => st.setIndex);
  const nc = meta.shape[0];
  useEffect(() => {
    if (useApp.getState().channels.length !== nc) setChannels(defaultChannels(nc, meta.channels.map((c) => c.name)));
    const [, z, y, x] = meta.shape;
    setIndex("z", Math.floor(z / 2));
    setIndex("y", Math.floor(y / 2));
    setIndex("x", Math.floor(x / 2));
  }, [meta, nc, setChannels, setIndex]);
}

/** Once a stack's first preview that found anything lands, show the plane where it found the most structures, or a
    depth preview's brightest slice, near the surface the dye entered (the middle plane until then, which may be dark
    below a dye's reach), unless the user has moved off the middle since. A preview that found nothing settles
    nothing: a dye's profile asked for next still moves it. */
export function usePeakSlice(meta: StackMeta) {
  const found = useApp((st) => st.overlay?.perSlice ?? null);
  const signal = useApp((st) => st.signal);
  const perSlice = found ?? signal;
  const setIndex = useApp((st) => st.setIndex);
  const settled = useRef<string | null>(null);
  useEffect(() => {
    const nz = meta.shape[1];
    if (settled.current === meta.path || !perSlice || perSlice.length !== nz) return;
    const peak = peakPlane(perSlice);
    if (peak === null) return;
    settled.current = meta.path;
    if (useApp.getState().index.z === Math.floor(nz / 2)) setIndex("z", peak);
  }, [meta, perSlice, setIndex]);
}
