// An analysis's named presets (`presets.PRESETS`): one choice at the top of its settings that
// fills the form below, every setting staying editable; Experiment's and Explore's alike.

import type { Analysis } from "@/api/types";
import "@/api/presets";
import { listed } from "@/lib/format";
import { SettingsForm, type SettingValues } from "./SettingsForm";
import s from "./PresetPicker.module.css";

/** The catalog setting a preset is chosen by (`cli_options.preset_option`). */
export const PRESET = "preset";

/** The settings a preset fills that now hold another value, by name. */
export function changedFromPreset(analysis: Analysis, values: SettingValues): string[] {
  const preset = analysis.presets?.[String(values[PRESET])];
  if (!preset) return [];
  return Object.entries(preset.settings)
    .filter(([name, v]) => name in values && JSON.stringify(values[name]) !== JSON.stringify(v))
    .map(([name]) => name);
}

/** The preset menu, with what the chosen preset is and which of its settings were changed since; nothing for an
    analysis without presets. `onApply` sets every value it is given at once. */
export function PresetPicker({ analysis, values, onApply }: { analysis: Analysis; values: SettingValues; onApply: (set: SettingValues) => void }) {
  const param = analysis.params?.find((p) => p.name === PRESET);  // a partly loaded entry may have none yet
  const presets = analysis.presets ?? {};
  if (!param || Object.keys(presets).length === 0) return null;
  const chosen = String(values[PRESET] ?? param.default);
  const preset = presets[chosen];
  const labelOf = (name: string) => analysis.params.find((p) => p.name === name)?.label ?? name;
  const changed = changedFromPreset(analysis, values).map(labelOf);
  // a preset fills its settings; None puts those the chosen one filled back to their defaults
  const defaults = Object.fromEntries(Object.keys(preset?.settings ?? {}).flatMap((name) => {
    const p = analysis.params.find((q) => q.name === name);
    return p ? [[name, p.default]] : [];
  }));
  const pick = (_: string, name: unknown) => onApply({ ...(presets[String(name)] ? {} : defaults), [PRESET]: name, ...(presets[String(name)]?.settings ?? {}) });
  return (
    <div className={s.preset}>
      <SettingsForm params={[param]} values={{ [PRESET]: chosen }} onChange={pick} />
      {preset && (
        <p className={s.note} aria-live="polite">
          {`${preset.summary} It fills ${Object.keys(preset.settings).length} settings below; each stays editable.`}
          {changed.length > 0 && ` Changed since: ${listed(changed)}.`}
        </p>
      )}
    </div>
  );
}

/** `params` without the preset setting, which `PresetPicker` shows. */
export const withoutPreset = <P extends { name: string }>(params: readonly P[]): P[] => params.filter((p) => p.name !== PRESET);
