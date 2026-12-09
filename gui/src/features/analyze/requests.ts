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

/** The preview request for an analysis, or null when it has no live preview. */
export function buildPreviewRequest(analysis: Analysis, values: SettingValues, path: string, blank: string | null): PreviewRequest | null {
  if (!analysis.previewable) return null;
  return { kind: analysis.id, body: { path, ...(analysis.uses_blank && { blank }), ...previewBody(analysis, values) } };
}

/** A stable key for a request: equal keys mean the same computation. */
export const requestKey = (r: PreviewRequest | null) => (r ? `${r.kind}:${JSON.stringify(r.body)}` : "");
