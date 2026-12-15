// Units in pixels (or, for depth, in slices) while a view of uncalibrated files shows: the run's view, Experiment's Run panel, Explore's panel.

import { useEffect, useId } from "react";
import { holdPixelUnits, type PixelUnits, releasePixelUnits } from "./metrics";

/** Hold how this view's units show (`on`: pixels, slices along z, or µm) for as long as it shows; the newest view's
    answer wins, and a view that goes never resets the one after it. */
export function usePixelUnits(on: PixelUnits): void {
  const view = useId();
  // exception MOD-1: held while rendering, not in an effect: the labels below are computed in this same render and
  // must already say pixels; an effect would draw them once in µm. Each view holds only its own answer.
  holdPixelUnits(view, on);
  useEffect(() => () => releasePixelUnits(view), [view]);
}
