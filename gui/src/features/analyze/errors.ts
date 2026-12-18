// Preview failures in words that say what happened and how to fix it.

import { ApiError } from "@/api/client";
import type { Param } from "@/api/types";
import { missingText, withNames } from "@/lib/missing";
import { windowProblem } from "@/lib/windows";
import { sameChannelProblem } from "@/features/experiment/liveDead";
import { APP_NAME } from "@/lib/appName";

/** A server message as a sentence: capitalised (unless it starts with a file's own name, kept as it is
    spelt), ending in a full stop. */
function sentence(m: string, paths: readonly string[] = []): string {
  const t = m.trim();
  // the name, then a space, a colon or the end: "b" does not name "blank b.tif"
  const startsWithName = (n: string) => !!n && (t === n || [" ", ":", "'"].some((c) => t.startsWith(`${n}${c}`)));
  const named = paths.some((p) => {
    const name = p.split(/[\\/]/).pop() ?? "";
    return startsWithName(name) || startsWithName(name.replace(/(\.ome)?\.[A-Za-z0-9]+$/, ""));
  });
  const s = named ? t : t.charAt(0).toUpperCase() + t.slice(1);
  return /[.!?]$/.test(s) ? s : `${s}.`;
}

/** 2D coverage refuses a z-stack (gui/preview.py): no setting fixes that. */
const Z_STACK_FOR_2D = /has \d+ slices; 2D coverage measures 2D images/;
/** A field smaller than the squares the surface is found in (`surface.surface_map`): only reading the first slice as
    the surface measures it. */
const SURFACE_SQUARES = /the surface is found in squares of \d+ pixels, larger than the image/i;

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
  // the server's refusal (`gui/security.refusal`) says which folders may be read and how to add one: nothing to add
  403: "",
};

/** "/a/Gels/t1.tif does not exist" → "t1 is missing (last seen in a › Gels)": a missing file by name, never its path. */
const GONE = /^(.+) does not exist$/;

/** The channel names of a Python list in a server message ("['Alexa Fluor 488', 'PI']"). */
export const listedNames = (list: string) => [...list.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1] ?? m[2] ?? "");

/** Only channels that are no live or dead dye left for a Live/Dead role (`viability_channels.NUCLEAR_LEFT`, `DEATH_LEFT`): the
    channels left (`said`, joined by ", ") named one by one when the stack's names (`names`) make them several (r14 ood L11), else
    as one name, quoted when it holds a comma. Nuclear stains and transmitted light mark every cell or none; an apoptosis marker
    or a fixed-cell stain is no live dye, whatever dye it carries. */
function nuclearLeft(role: string, names: readonly string[], said: string, marker: boolean): string {
  const several = names.filter((n) => said.includes(n));
  const many = several.length > 1 && several.join(", ") === said;
  const are = marker ? "apoptosis markers or fixed-cell stains, which are no live or dead dyes" : "nuclear or structural stains or transmitted light, which mark every cell or none";
  const is = marker ? "an apoptosis marker or a fixed-cell stain, which is no live or dead dye" : "a nuclear stain or transmitted light, which marks every cell or none";
  const which = many ? `the channels left, ${several.map((n) => `“${n}”`).join(", ")}, are ${are}` : `the channel left, ${said.includes(",") ? `“${said}”` : said}, is ${is}`;
  return `No channel name shows a ${role} dye, and ${which}: choose the ${role} channel`;
}

/** Live/Dead's channel refusals (`viability.resolve_live_dead`) in words; null for any other message. */
export function liveDeadText(message: string): string | null {
  const left = /no channel name identifies the (live|dead) channel among \[(.*?)\], and the channel left by position \((.*)\) is (a nuclear stain|an apoptosis marker)/.exec(message);
  if (left) return nuclearLeft(left[1]!, listedNames(left[2]!), left[3]!, left[4] === "an apoptosis marker");
  const same = /live and dead are both channel (\d+) of \[(.*)\]/.exec(message);
  if (same) return sameChannelProblem({ live_channel: Number(same[1]), dead_channel: Number(same[1]) }, listedNames(same[2]!));
  const short = /channel (\d+) requested but the file has (\d+) channels \[(.*)\]/.exec(message);
  if (!short) return null;
  const names = listedNames(short[3]!);
  return Number(short[2]) < 2
    ? `This stack has one channel${names[0] ? ` (${names[0]})` : ""}, so it has no live and dead channels to count.`
    : `This stack has ${short[2]} channels (${names.join(", ")}), so it has no channel ${Number(short[1]) + 1}: choose its live and dead channels again.`;
}

/** A volume holding NaN or infinite values (`domains`): no setting fixes that. */
const NOT_NUMBERS = /contains NaN or inf/;
/** A volume of one value throughout ("No contrast: every voxel holds 1000"): no setting fixes that either. */
const ONE_VALUE = /\bevery voxel holds\b/i;
/** A depth profile whose first slices hold nothing to normalise to (`depth.normalize_to_surface`). */
const NO_SURFACE_SIGNAL = /^near-surface reference is \S+ \(non-positive or NaN\); cannot normalise/;

const fileName = (path: string | undefined) => path?.split(/[\\/]/).pop() ?? "";

/** A stack the reader could not read (gui/stacks.py `request_stack`): "cannot read <name>: <why>". */
const UNREADABLE = /^cannot read ([^:]+): (.*)$/s;

/** The server's messages that are about the data, not the settings, in words; null for any other. */
function dataProblem(message: string, paths: readonly string[]): string | null {
  const unreadable = UNREADABLE.exec(message.trim());
  if (unreadable) return sentence(`${unreadable[1]} cannot be read: ${unreadable[2]!.replace(`${unreadable[1]}: `, "")}`, [unreadable[1]!]);
  if (NOT_NUMBERS.test(message)) return "The stack holds values that are not numbers (NaN or infinite), so structures cannot be found in it.";
  if (NO_SURFACE_SIGNAL.test(message.trim())) return `The first slices of ${fileName(paths[0]) || "the stack"} hold no signal${paths[1] ? " after the blank is subtracted" : ""}, so the profile cannot be normalised.`;
  return null;
}

/** What to do about a refused preview: a z-stack under 2D coverage needs another analysis; a refused setting
    names the blank stack only when the preview has one (`paths`: the stack, then its blank). */
function fixFor(err: ApiError, paths: readonly string[], params: readonly Param[]): string {
  if (SURFACE_SQUARES.test(err.message)) {
    // the setting by the name the form gives it, never a vague "change the settings" (r15 ood L11)
    const surface = params.find((p) => p.name === "surface");
    return `Set ${surface?.label ?? "Sample surface"} to ${surface?.choice_labels?.first_slice ?? "First slice"}, then update the preview.`;
  }
  if (Z_STACK_FOR_2D.test(err.message)) return "Choose 3D network and coverage for a z-stack, or open a single-slice image, such as a projection saved as a 2D file.";
  if (NOT_NUMBERS.test(err.message)) return "No setting changes this: export the stack again without masked or empty values, or open another stack.";
  if (ONE_VALUE.test(err.message)) return "No setting changes this: the stack holds one value throughout. Open another stack.";
  if (UNREADABLE.test(err.message.trim())) return "No setting changes this: open another stack.";
  if (NO_SURFACE_SIGNAL.test(err.message.trim())) return `Choose ${paths[1] ? "another blank, or none" : "a blank only if it is dimmer than the sample"}, or set the sample surface to be detected automatically.`;
  // a Live/Dead refusal already says which setting to choose
  if (liveDeadText(err.message)) return "";
  if (err.status === 422 && paths.filter(Boolean).length < 2) return "Change the settings, then update the preview.";
  return FIXES[err.status] ?? "Update the preview to try again. If it keeps failing, report it with the details below.";
}

/** What went wrong with a preview, and what to do about it; `paths` (the stack, its blank) are said by name. */
export function previewErrorText(err: unknown, params: readonly Param[] = [], paths: readonly string[] = []): { message: string; fix: string; detail?: string } {
  if (err instanceof ApiError) {
    const gone = err.status === 404 ? GONE.exec(err.message.trim())?.[1] : undefined;
    const plain = dataProblem(err.message, paths);
    if (plain) return { message: plain, fix: fixFor(err, paths, params) };
    const said = gone ? missingText(gone) : withNames(windowProblem(err.message) ?? liveDeadText(err.message) ?? plainSettingNames(err.message, params), paths);
    // the status line the server sent, for the details (never in the sentence itself)
    return { message: sentence(said, paths), fix: fixFor(err, paths, params), ...(err.statusLine && { detail: err.statusLine }) };
  }
  return { message: `The ${APP_NAME} server did not answer.`, fix: `Check that ${APP_NAME} is still running, then update the preview.` };
}
