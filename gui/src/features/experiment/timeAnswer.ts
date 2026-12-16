// A time-lapse answer is the reading of the files it was given for: it goes with a run only while a stack has time
// points, never carried to the stacks of another dataset (r15 Live/Dead R15-8).

import type { Imaging } from "@/api/types";
import type { SettingValues } from "@/components";

/** Whether any stack read (`imaging`) is a time-lapse. */
export const hasTimeLapse = (imaging: ReadonlyMap<string, Imaging>) => [...imaging.values()].some((im) => (im.time_points ?? 1) > 1);

/** `settings` without its time-lapse answer (`time_points`) when no stack read is a time-lapse; else as they are. */
export function withTimeAnswer(settings: SettingValues, imaging: ReadonlyMap<string, Imaging>): SettingValues {
  if (!("time_points" in settings) || hasTimeLapse(imaging)) return settings;
  const { time_points: _answer, ...rest } = settings; // eslint-disable-line @typescript-eslint/no-unused-vars
  return rest;
}
