// The settings a form offers of an analysis's catalog: Experiment's and Explore's, so both count the same (r15 desktop L13).

import type { Param } from "@/api/types";

/** The reading option of a time-lapse file (`cli_measure.reading_options`). */
const TIME_POINTS = "time_points";

/** `params` less those that cannot apply: how a folder names its conditions without `conditions` to fill (a manifest
    analysis's experiment), and the time to measure where no file is a time-lapse (`timeLapse`). */
export const offeredSettings = (params: readonly Param[], { conditions, timeLapse }: { conditions: boolean; timeLapse: boolean }): Param[] =>
  params.filter((p) => (conditions || p.name !== "condition_from") && (p.name !== TIME_POINTS || timeLapse));
