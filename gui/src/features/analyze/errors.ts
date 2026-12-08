// Preview failures in words that say what happened and how to fix it.

import { ApiError } from "@/api/client";
import type { Param } from "@/api/types";
import { windowProblem } from "@/lib/windows";

/** A server message as a sentence: capitalised, ending in a full stop. */
function sentence(m: string): string {
  const t = m.trim();
  const s = t.charAt(0).toUpperCase() + t.slice(1);
  return /[.!?]$/.test(s) ? s : `${s}.`;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The server names settings by their code names ("surface 'detect' supports
 * only reducer 'mean'", "params.enrich must be …"); say them as the form does
 * ("Gel surface “Detect automatically” supports only Slice average “mean”").
 */
export function plainSettingNames(message: string, params: readonly Param[]): string {
  let out = message;
  for (const p of [...params].sort((a, b) => b.name.length - a.name.length)) {
    const choice = (v: string) => p.choice_labels?.[v] ?? v;
    // name 'value', name='value', name "value"
    out = out.replace(new RegExp(`\\b(?:params\\.)?${escape(p.name)}\\s*=?\\s*['"]([^'"]+)['"]`, "g"), (_, v: string) => `${p.label} “${choice(v)}”`);
    // a bare code name: only snake_case or dotted ones are unmistakably code
    if (p.name.includes("_")) out = out.replace(new RegExp(`\\b(?:params\\.)?${escape(p.name)}\\b`, "g"), p.label);
    else out = out.replace(new RegExp(`\\bparams\\.${escape(p.name)}\\b`, "g"), p.label);
  }
  return out;
}

const FIXES: Record<number, string> = {
  422: "Change the settings or the blank stack, then update the preview.",
  404: "The file may have moved or been renamed. Open it again from the library.",
  403: "This folder is not one FluoroStats was allowed to read. Restart it with this folder allowed.",
};

/** What went wrong with a preview, and what to do about it. */
export function previewErrorText(err: unknown, params: readonly Param[] = []): { message: string; fix: string } {
  if (err instanceof ApiError) {
    return { message: sentence(windowProblem(err.message) ?? plainSettingNames(err.message, params)), fix: FIXES[err.status] ?? "Update the preview to try again. If it keeps failing, the server log says more." };
  }
  return { message: "The FluoroStats server did not answer.", fix: "Check that FluoroStats is still running, then update the preview." };
}
