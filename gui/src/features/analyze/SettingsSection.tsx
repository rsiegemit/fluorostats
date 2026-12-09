import type { Analysis, ChannelInfo } from "@/api/types";
import { Section, SettingsForm, type SettingValues } from "@/components";
import { BlankPicker } from "./BlankPicker";

interface SettingsSectionProps {
  analysis: Analysis;
  values: SettingValues;
  onChange: (name: string, value: unknown) => void;
  stackPath: string;
  blank: string | null;
  onBlankChange: (path: string | null) => void;
  channels: ChannelInfo[] | undefined;
  onReset: () => void;
}

/** The chosen analysis's settings, with the blank picker where it needs one. A
    combination the server cannot run comes back as the preview's error, in the form's words. */
export function SettingsSection({ analysis, values, onChange, stackPath, blank, onBlankChange, channels, onReset }: SettingsSectionProps) {
  return (
    <Section title="Settings">
      {analysis.uses_blank && <BlankPicker stackPath={stackPath} value={blank} onChange={onBlankChange} />}
      <SettingsForm params={analysis.params} values={values} onChange={onChange} channels={channels} onReset={onReset} />
    </Section>
  );
}
