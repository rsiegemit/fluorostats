// An experiment holding label images (ground truth to score a segmentation against): the run saves its
// objects as label images by default, so it can be scored afterwards without running it again.

import type { Param } from "@/api/types";
import type { SettingValues } from "@/components";
import type { Draft } from "./model";

/** The setting that saves a run's objects as label images. */
export const SAVE_LABELS = "save_labels";

/** Said when the setting was turned on for the label images found. */
export const SAVED_OBJECTS_NOTE = "Label images were found with the stacks, so “Save the objects as label images” is on: the run can be scored against them.";

/** `settings` with the run's objects saved as label images when the draft holds label images, the analysis can save
    them and the user has not set it (`overrides`); and the sentence saying so, else null. Label images left out of the
    measuring (the run question's "Leave them out") still count: the run is scored against them afterwards. */
export function withSavedObjects(settings: SettingValues, draft: Draft, params: readonly Param[], overrides: SettingValues | undefined): { settings: SettingValues; note: string | null } {
  const labelled = draft.conditions.some((c) => c.stacks.some((st) => st.labels)) || (draft.leftOutStacks ?? []).some((x) => x.stack.labels);
  const can = params.some((p) => p.name === SAVE_LABELS);
  if (!labelled || !can || overrides?.[SAVE_LABELS] !== undefined || settings[SAVE_LABELS] === true) return { settings, note: null };
  return { settings: { ...settings, [SAVE_LABELS]: true }, note: SAVED_OBJECTS_NOTE };
}
