import { useEffect } from "react";
import type { Axis, StackMeta } from "@/api/types";
import { defaultChannels, useApp, type ViewMode } from "@/app/store";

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
    if (useApp.getState().channels.length !== nc) setChannels(defaultChannels(nc));
    const [, z, y, x] = meta.shape;
    setIndex("z", Math.floor(z / 2));
    setIndex("y", Math.floor(y / 2));
    setIndex("x", Math.floor(x / 2));
  }, [meta, nc, setChannels, setIndex]);
}
