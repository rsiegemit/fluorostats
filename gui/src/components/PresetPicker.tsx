// An analysis's named presets (`presets.PRESETS`): one choice at the top of its settings that
// fills the form below, every setting staying editable; Experiment's and Explore's alike.

import type { Analysis } from "@/api/types";
import { PRESET } from "@/api/presets";
import { listed } from "@/lib/format";
import { SettingsForm, type SettingValues } from "./SettingsForm";
import s from "./PresetPicker.module.css";

export { PRESET };

/** The settings a preset fills that now hold another value, by name. */
export function changedFromPreset(analysis: Analysis, values: SettingValues): string[] {
  const preset = analysis.presets?.[String(values[PRESET])];
  if (!preset) return [];
  return Object.entries(preset.settings)
    .filter(([name, v]) => name in values && JSON.stringify(values[name]) !== JSON.stringify(v))
    .map(([name]) => name);
}

/** What choosing preset `to` sets, as `presets.chosen_values` does (both held to tests/preset_values_cases.json): the
    settings the current preset filled back to their `defaults`, then those `to` fills (`filled`: each preset's settings),
    so None fills nothing and keeps nothing a preset filled. */
export function presetChange(values: SettingValues, to: string, filled: Record<string, SettingValues>, defaults: SettingValues): SettingValues {
  const of = (name: unknown): SettingValues => (Object.hasOwn(filled, String(name)) ? filled[String(name)]! : {});
  const reset = Object.fromEntries(Object.keys(of(values[PRESET])).filter((k) => k in defaults).map((k) => [k, defaults[k]]));
  return { ...reset, ...of(to), [PRESET]: to };
}

/** What choosing preset `to` sets in `analysis`'s settings (`presetChange` with the analysis's presets and defaults). */
export function choosePreset(analysis: Analysis, values: SettingValues, to: string): SettingValues {
  const filled = Object.fromEntries(Object.entries(analysis.presets ?? {}).map(([name, p]) => [name, p.settings]));
  const defaults = Object.fromEntries(analysis.params.map((p) => [p.name, p.default]));
  return presetChange(values, to, filled, defaults);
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
  const pick = (_: string, name: unknown) => onApply(choosePreset(analysis, values, String(name)));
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
