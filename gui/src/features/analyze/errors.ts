// Preview failures in words that say what happened and how to fix it.

import { ApiError } from "@/api/client";
import type { Param } from "@/api/types";
import { missingText, withNames } from "@/lib/missing";
import { windowProblem } from "@/lib/windows";
import { sameChannelProblem } from "@/features/experiment/liveDead";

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
  404: "Find it again in the library, or open another stack.",
  403: "This folder is not one FluoroStats was allowed to read. Restart it with this folder allowed.",
};

/** "/a/Gels/t1.tif does not exist" → "t1 is missing (last seen in a › Gels)": a missing file by name, never its path. */
const GONE = /^(.+) does not exist$/;

/** The channel names of a Python list in a server message ("['Alexa Fluor 488', 'PI']"). */
const listedNames = (list: string) => [...list.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1] ?? m[2] ?? "");

/** Live/Dead's channel refusals (`viability.resolve_live_dead`) in words; null for any other message. */
function liveDeadText(message: string): string | null {
  const same = /live and dead are both channel (\d+) of \[(.*)\]/.exec(message);
  if (same) return sameChannelProblem({ live_channel: Number(same[1]), dead_channel: Number(same[1]) }, listedNames(same[2]!));
  const short = /channel (\d+) requested but the file has (\d+) channels \[(.*)\]/.exec(message);
  if (!short) return null;
  const names = listedNames(short[3]!);
  return Number(short[2]) < 2
    ? `This stack has one channel${names[0] ? ` (${names[0]})` : ""}, so it has no live and dead channels to count.`
    : `This stack has ${short[2]} channels (${names.join(", ")}), so it has no channel ${Number(short[1]) + 1}: choose its live and dead channels again.`;
}

/** What went wrong with a preview, and what to do about it; `paths` (the stack, its blank) are said by name. */
export function previewErrorText(err: unknown, params: readonly Param[] = [], paths: readonly string[] = []): { message: string; fix: string } {
  if (err instanceof ApiError) {
    const gone = err.status === 404 ? GONE.exec(err.message.trim())?.[1] : undefined;
    const said = gone ? missingText(gone) : withNames(windowProblem(err.message) ?? liveDeadText(err.message) ?? plainSettingNames(err.message, params), paths);
    return { message: sentence(said), fix: FIXES[err.status] ?? "Update the preview to try again. If it keeps failing, the server log says more." };
  }
  return { message: "The FluoroStats server did not answer.", fix: "Check that FluoroStats is still running, then update the preview." };
}
