// Settings → preview request bodies, field for field as the server's Pydantic
// models expect them (src/fluorostats/gui/preview.py: Quant3DIn, DomainsIn, DepthIn).
// Only set values are sent: the server's models default the rest from the drivers.

import type { Analysis, AnalysisId } from "@/api/types";
import type { SettingValues } from "@/components";
import { ANALYSES } from "@/lib/analyses";

export interface PreviewRequest {
  kind: AnalysisId;
  body: Record<string, unknown>;
}

/** Settings the server would reject, in words that say how to fix them. Empty when fine. */
export const settingProblems = (id: AnalysisId, values: SettingValues): string[] => ANALYSES[id].problems?.(values) ?? [];

/** The preview request for an analysis, or null when it has no live preview. */
export function buildPreviewRequest(analysis: Analysis, values: SettingValues, path: string, blank: string | null): PreviewRequest | null {
  const body = ANALYSES[analysis.id].previewBody;
  if (!analysis.previewable || !body) return null;
  return { kind: analysis.id, body: { path, ...(analysis.uses_blank && { blank }), ...body(values) } };
}

/** A stable key for a request: equal keys mean the same computation. */
export const requestKey = (r: PreviewRequest | null) => (r ? `${r.kind}:${JSON.stringify(r.body)}` : "");
