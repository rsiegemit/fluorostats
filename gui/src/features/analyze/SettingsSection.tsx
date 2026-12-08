import type { Analysis, ChannelInfo } from "@/api/types";
import { Notice, Section, SettingsForm, type SettingValues } from "@/components";
import { BlankPicker } from "./BlankPicker";
import { usesBlank } from "./requests";

interface SettingsSectionProps {
  analysis: Analysis;
  values: SettingValues;
  onChange: (name: string, value: unknown) => void;
  stackPath: string;
  blank: string | null;
  onBlankChange: (path: string | null) => void;
  channels: ChannelInfo[] | undefined;
  problems: string[];
}

/** The chosen analysis's settings, with the blank picker where it needs one and the reasons a combination cannot run. */
export function SettingsSection({ analysis, values, onChange, stackPath, blank, onBlankChange, channels, problems }: SettingsSectionProps) {
  return (
    <Section title="Settings">
      {usesBlank(analysis.id) && <BlankPicker stackPath={stackPath} value={blank} onChange={onBlankChange} />}
      <SettingsForm params={analysis.params} values={values} onChange={onChange} channels={channels} />
      {problems.map((p) => (
        <Notice key={p} tone="warn" title="This combination cannot run">
          {p}
        </Notice>
      ))}
    </Section>
  );
}
