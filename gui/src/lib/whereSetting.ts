// Where a sentence sends a person to find a setting, from the one rule that places it (settingLayout), never a group's name typed out.

import { OTHER_SETTINGS, SETTING_GROUPS, type SettingGroup } from "./settingGroups";
import { FOLD_AT_LEAST, rowCount } from "./settingLayout";

/** The setting that saves a run's objects as label images, which scoring and comparing runs need. */
export const SAVE_LABELS = "save_labels";

/** Where an advanced setting is in its form: "under Output" when its group has a header, "with the first settings" when its
    group's rows are shown flat, "under More settings" when no group names it. */
export function whereSetting(name: string, groups: readonly SettingGroup[] = SETTING_GROUPS): string {
  const group = groups.find((g) => g.names.includes(name));
  if (!group) return `under ${OTHER_SETTINGS}`;
  return rowCount(group.names.map((n) => ({ name: n }))) >= FOLD_AT_LEAST ? `under ${group.label}` : "with the first settings";
}
