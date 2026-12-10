// Settings → preview request bodies, with the fields the catalog says the server's
// request models take (src/fluorostats/gui/preview.py).
// Only set values are sent: the server's models default the rest from the drivers.

import type { Analysis, AnalysisId } from "@/api/types";
import type { SettingValues } from "@/components";
import { previewBody } from "@/lib/settingsRequest";

export interface PreviewRequest {
  kind: AnalysisId;
  body: Record<string, unknown>;
}

/** The preview request for an analysis, or null when it has no live preview. `runBlanks`, a depth run's several
    blanks for the stack opened from it, are averaged as the run averaged them. */
export function buildPreviewRequest(analysis: Analysis, values: SettingValues, path: string, blank: string | null, runBlanks: readonly string[] = []): PreviewRequest | null {
  if (!analysis.previewable) return null;
  const several = analysis.id === "depth" && runBlanks.length > 1 ? { blanks: [...runBlanks] } : {};
  return { kind: analysis.id, body: { path, ...(analysis.uses_blank && { blank }), ...several, ...previewBody(analysis, values) } };
}

/** A stable key for a request: equal keys mean the same computation. */
export const requestKey = (r: PreviewRequest | null) => (r ? `${r.kind}:${JSON.stringify(r.body)}` : "");
