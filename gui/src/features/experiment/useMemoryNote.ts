// Before Run: whether a stack of the run would need more memory than this computer allows.

import { usePreviewEstimate } from "@/api/hooks";
import type { Analysis } from "@/api/types";
import type { SettingValues } from "@/components";
import { memoryText, poolLabel, poolingText } from "@/features/analyze/budgetText";
import { hasBudget, pooling } from "@/features/analyze/usePreviewBudget";
import { basename, fileStem } from "@/lib/format";

export interface MemoryNote {
  title: string;
  text: string;
}

/** What the run's first stack (`path`) would need with these settings, when that is more than this computer
    allows, and how to fit it; null when it fits, is not known yet, or the analysis cannot pool pixels. */
export function useMemoryNote(analysis: Analysis | null | undefined, path: string | null, settings: SettingValues): MemoryNote | null {
  const kind = analysis && hasBudget(analysis) ? analysis.id : null;
  const e = usePreviewEstimate(kind, path, pooling(settings)).data;
  if (!analysis || !path || !e || e.fits) return null;
  return {
    title: `Each stack like ${fileStem(basename(path))} needs ${memoryText(e)}`,
    text: `The run may be very slow or stop. ${poolingText(e, poolLabel(analysis))}`.trim(),
  };
}
