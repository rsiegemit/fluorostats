import { useEffect, useRef } from "react";
import { useAnalyses } from "@/api/hooks";
import type { Axis, StackMeta } from "@/api/types";
import { defaultChannels, useApp, type ViewMode } from "@/app/store";
import { useAnalyze } from "@/features/analyze/analyzeStore";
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

/** Whether the analysis Explore shows measures along depth from the surface (a dye's penetration): its stacks open at
    their first slice, where the dye enters, never on a dark middle slice below its reach. */
export function useDepthwise(): boolean {
  const id = useAnalyze((st) => st.analysis);
  const { data: analyses } = useAnalyses();
  return !!analyses?.find((a) => a.id === id)?.fits_windows;
}

/** The slice a stack of `nz` slices opens on: the first for a depth analysis, else the middle. */
export const openingSlice = (nz: number, depthwise: boolean) => (depthwise ? 0 : Math.floor(nz / 2));

/** On open: one display setting per channel, every index in the middle (z at `openingSlice`). Returns whether the
    analysis shown is a depth analysis (`useDepthwise`), for `usePeakSlice`. The analysis known only after the stack
    opened (the catalog still loading in a fresh window) moves z to its opening slice, while the user has not moved it. */
export function useOpenDefaults(meta: StackMeta): boolean {
  const depthwise = useDepthwise();
  const setChannels = useApp((st) => st.setChannels);
  const setIndex = useApp((st) => st.setIndex);
  const opened = useRef<{ path: string; z: number } | null>(null);
  const nc = meta.shape[0];
  useEffect(() => {
    if (useApp.getState().channels.length !== nc) setChannels(defaultChannels(nc, meta.channels.map((c) => c.name)));
    const [, z, y, x] = meta.shape;
    opened.current = { path: meta.path, z: openingSlice(z, depthwise) };
    setIndex("z", opened.current.z);
    setIndex("y", Math.floor(y / 2));
    setIndex("x", Math.floor(x / 2));
    // the analysis settling after the stack opened is the next effect's
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta, nc, setChannels, setIndex]);
  useEffect(() => {
    const was = opened.current;
    const z = openingSlice(meta.shape[1], depthwise);
    if (!was || was.path !== meta.path || was.z === z || useApp.getState().index.z !== was.z) return;
    opened.current = { path: meta.path, z };
    setIndex("z", z);
  }, [depthwise, meta, setIndex]);
  return depthwise;
}

/** Once a stack's first preview that found anything lands, show the plane where it found the most structures, or a
    depth preview's brightest slice, near the surface the dye entered (the middle plane until then, which may be dark
    below a dye's reach), unless the user has moved off the middle since. A preview that found nothing settles
    nothing: a dye's profile asked for next still moves it. */
export function usePeakSlice(meta: StackMeta, depthwise = false) {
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
    if (useApp.getState().index.z === openingSlice(nz, depthwise)) setIndex("z", peak);
  }, [meta, perSlice, setIndex, depthwise]);
}
