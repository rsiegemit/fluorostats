// The dense-nuclei suggestion: one quiet line under the preset menu when the engine judges the stack to look like dense
// nuclei that the default settings merge (`dense_hint`). It only suggests: Apply sets the preset as the menu does, Dismiss
// hides it for the stack's folder (remembered in this browser), and nothing is ever applied by itself.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Analysis } from "@/api/types";
import { api } from "@/api/client";
import { DENSE_NUCLEI } from "@/api/presets";
import { Button, Notice, NoticeActions, PRESET, choosePreset, type SettingValues } from "@/components";
import { dirname } from "@/lib/format";
import { previewBody } from "@/lib/settingsRequest";
import { safeLocalStorage } from "@/lib/storage";

const KEY = "fluorostats.presetHintDismissed";
/** The folders a dismissal is remembered for, the latest kept: the list never grows without bound. */
export const DISMISSED_KEPT = 100;

function dismissedFolders(): string[] {
  try {
    const all: unknown = JSON.parse(safeLocalStorage()?.getItem(KEY) ?? "[]");
    return Array.isArray(all) ? all.filter((f): f is string => typeof f === "string") : [];
  } catch {
    return [];
  }
}

/** Remember that the suggestion was dismissed for `folder` (blocked storage: it is offered again next launch). */
function dismissFolder(folder: string): void {
  try {
    const kept = [...dismissedFolders().filter((f) => f !== folder), folder].slice(-DISMISSED_KEPT);
    safeLocalStorage()?.setItem(KEY, JSON.stringify(kept));
  } catch {
    /* storage blocked or full */
  }
}

interface PresetHintProps {
  analysis: Analysis;
  values: SettingValues;
  /** The stack checked: the one open (Explore), or the folder's first (Experiment). */
  stackPath: string | null | undefined;
  /** Where a dismissal holds; the stack's own folder when not given. */
  folder?: string | null;
  /** Sets several settings at once, as the preset menu's `onApply`. */
  onApply: (set: SettingValues) => void;
}

/** The suggestion, or nothing: for an analysis without the preset, with it already chosen, dismissed for the folder, or
    for a stack the engine does not judge dense (or cannot read: the preview says why). */
export function PresetHint({ analysis, values, stackPath, folder, onApply }: PresetHintProps) {
  const [dismissed, setDismissed] = useState(() => dismissedFolders());
  const preset = analysis.presets?.[DENSE_NUCLEI];
  const where = folder ?? dirname(stackPath ?? "");
  if (!preset || !stackPath || values[PRESET] === DENSE_NUCLEI || dismissed.includes(where)) return null;
  const dismiss = () => {
    dismissFolder(where);
    setDismissed((was) => [...was, where]);
  };
  return <Suggestion analysis={analysis} values={values} stackPath={stackPath} label={preset.label} onApply={() => onApply(choosePreset(analysis, values, DENSE_NUCLEI))} onDismiss={dismiss} />;
}

/** The line, once the engine has judged the stack dense; asked only where a suggestion could be shown. */
function Suggestion({ analysis, values, stackPath, label, onApply, onDismiss }: { analysis: Analysis; values: SettingValues; stackPath: string; label: string; onApply: () => void; onDismiss: () => void }) {
  // only what the check reads: the channel, the time point and the sizes given; not every setting change asks again.
  // Asked again when stale (a stack changed on disk is checked anew: the engine remembers by modification time)
  const { channel, time_points, pixel_size_um, z_step_um } = previewBody(analysis, values);
  const reading = { channel, time_points, pixel_size_um, z_step_um };
  const hint = useQuery({
    queryKey: ["preset-hint", stackPath, reading],
    queryFn: () => api.presetHint({ path: stackPath, ...reading }),
    retry: false,
  });
  if (hint.data?.preset !== DENSE_NUCLEI) return null;
  return (
    <Notice tone="info" live plain title="Looks like dense nuclei">
      {`Try the ${label} preset.`}
      <NoticeActions>
        <Button size="sm" onClick={onApply}>
          Apply
        </Button>
        <Button size="sm" variant="quiet" onClick={onDismiss} aria-label="Dismiss the dense nuclei suggestion for this folder">
          Dismiss
        </Button>
      </NoticeActions>
    </Notice>
  );
}
