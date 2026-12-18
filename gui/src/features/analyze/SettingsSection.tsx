import type { Analysis, ChannelInfo } from "@/api/types";
import { Notice, PRESET, PresetPicker, Section, SettingsForm, withoutPreset, type GivenValues, type SettingValues } from "@/components";
import type { Calibration } from "@/lib/calibration";
import { listed } from "@/lib/format";
import { SETTING_GROUPS } from "@/lib/settingGroups";
import { previewTakes } from "@/lib/settingsRequest";
import { BlankPicker } from "./BlankPicker";
import { PresetHint } from "./PresetHint";

/** Said under a setting the preview does not take (a run-only measure, how the run is grouped or saved). */
const RUN_ONLY = "Applies to the run only: this preview does not show it.";

/** The analysis's settings, each the preview does not take saying so, so a switch that leaves the preview as it is never reads as ignored. */
const withRunOnly = (analysis: Analysis) =>
  analysis.previewable ? analysis.params.map((p) => (previewTakes(analysis, p) ? p : { ...p, help: p.help ? `${p.help} ${RUN_ONLY}` : RUN_ONLY })) : analysis.params;

interface SettingsSectionProps {
  analysis: Analysis;
  values: SettingValues;
  onChange: (name: string, value: unknown) => void;
  /** Several settings at once (a preset's); one by one through `onChange` when not given. */
  onApply?: (set: SettingValues) => void;
  stackPath: string;
  blank: string | null;
  /** The blanks a run would average for this stack, and whether the preview does (no blank chosen yet). */
  blankGroup?: string[];
  blankAveraged?: boolean;
  /** `undefined`: back to the default (the averaged blanks). */
  onBlankChange: (path: string | null | undefined) => void;
  channels: ChannelInfo[] | undefined;
  onReset: () => void;
  /** The values the stack gave (its channels, its depth): not the person's changes. */
  given?: GivenValues;
  /** The stack's time points (1: not a time-lapse): how to read a time-lapse is offered only for one (r15 walk-6 L11). */
  timePoints?: number;
  /** The stack's pixel size and z-step, so a size changed to the other unit keeps its meaning. */
  calibration?: Calibration | null;
}

/** The chosen analysis's settings, with the blank picker where it needs one. A
    combination the server cannot run comes back as the preview's error, in the form's words. */
export function SettingsSection({ analysis, values, onChange, onApply, stackPath, blank, blankGroup, blankAveraged, onBlankChange, channels, onReset, given, timePoints = 1, calibration }: SettingsSectionProps) {
  const params = withoutPreset(withRunOnly(analysis).filter((p) => p.name !== "time_points" || timePoints > 1));
  const apply = onApply ?? ((set: SettingValues) => Object.entries(set).forEach(([name, v]) => onChange(name, v)));
  return (
    // named apart from the app's Settings in the top bar
    <Section title="Settings" name="Analysis settings">
      <PresetPicker analysis={analysis} values={values} onApply={apply} />
      <PresetHint analysis={analysis} values={values} stackPath={stackPath} onApply={apply} />
      {analysis.uses_blank && <BlankPicker stackPath={stackPath} value={blank} onChange={onBlankChange} dye={!!analysis.blank_is_dye} group={blankGroup} averaged={blankAveraged} />}
      <SettingsForm params={params} values={values} onChange={onChange} channels={channels} onReset={onReset} given={given} groups={SETTING_GROUPS} onApply={apply} calibration={calibration} />
      <RunOnlyNote analysis={analysis} values={values} own={given?.values} />
    </Section>
  );
}

/** The run-only settings moved from their defaults (the stack's own, `own`, where it set them: the 2D shortcuts on a
    z-stack, the dye named from its channel), named once under the form: the preview stays as it is for them. */
export function RunOnlyNote({ analysis, values, own = {} }: { analysis: Analysis; values: SettingValues; own?: SettingValues }) {
  if (!analysis.previewable) return null;
  const start = (p: Analysis["params"][number]) => (p.name in own ? own[p.name] : p.default);
  const moved = analysis.params.filter((p) => !previewTakes(analysis, p) && p.name in values && JSON.stringify(values[p.name]) !== JSON.stringify(start(p)) && p.name !== "workers" && p.name !== PRESET);
  if (!moved.length) return null;
  return <Notice>{`${listed(moved.map((p) => p.label))} ${moved.length === 1 ? "applies" : "apply"} to the run only: this preview does not show ${moved.length === 1 ? "it" : "them"}.`}</Notice>;
}
