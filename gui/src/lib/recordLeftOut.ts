// The files a run's record says were left out: those a folder run left out by itself (`left_out_auto`), and the
// record without the files the user left out or the run could not measure, so each is said once, as what it is.

import { isObj, str } from "./jsonValues";

/** A path's last two parts ("Glass 1D/a.oib"): a file the run recorded at its link's target still matches the path it was chosen by. */
const tail = (p: string) => p.split(/[\\/]/).filter(Boolean).slice(-2).join("/");

/** Why a folder run left a file out by itself (`cli_paths`: EMPTY, COPY, PREVIEW, EARLIER_OUTPUT, PICTURE). */
export type AutoLeftOutWhy = "empty" | "copy" | "preview" | "earlier_output" | "picture";
const AUTO_WHYS: readonly string[] = ["empty", "copy", "preview", "earlier_output", "picture"] satisfies AutoLeftOutWhy[];

/** A file a folder run left out by itself, why, and the copy it measured in its place (a copy only); never one the user
    left out (`left_out_why`) or the run could not measure (`skipped`): one story per file. */
export interface AutoLeftOut {
  file: string;
  why: AutoLeftOutWhy;
  kept?: string;
}

export function autoLeftOutOf(v: unknown, theirs: readonly string[]): AutoLeftOut[] {
  const said = new Set(theirs.map(tail));
  return (Array.isArray(v) ? v.filter(isObj) : []).flatMap((e) => {
    const file = str(e.file);
    const why = str(e.why);
    const kept = str(e.kept);
    return file && why && AUTO_WHYS.includes(why) && !said.has(tail(file)) ? [{ file, why: why as AutoLeftOutWhy, ...(kept ? { kept } : {}) }] : [];
  });
}

/** The record without the files the user left out of a folder run (the job's `left_out`: a file that could not be read)
    among its --leave-out blanks and the files it left out by itself: those are said as left out by the user, once. */
export function withoutLeftOut(config: Record<string, unknown> | null | undefined, leftOut: readonly string[] = []): Record<string, unknown> | null | undefined {
  if (!isObj(config) || !leftOut.length) return config;
  const gone = new Set(leftOut.map(tail));
  const kept = (v: unknown) => (Array.isArray(v) ? v.filter((p) => !gone.has(tail(typeof p === "string" ? p : (str(isObj(p) ? p.file : null) ?? "")))) : v);
  return { ...config, blanks_left_out: kept(config.blanks_left_out), left_out_auto: kept(config.left_out_auto) };
}

/** A file a run found and could not measure, as its failures.csv names it. */
export interface SkippedFile {
  condition: string;
  file: string;
}

/** The record without the stacks the run could not measure (`skipped`) among its conditions' stacks, so none is
    counted among its condition's samples. A folder run's record lists files, not conditions: it is unchanged. */
export function withoutSkipped(config: Record<string, unknown> | null | undefined, skipped: readonly SkippedFile[]): Record<string, unknown> | null | undefined {
  if (!isObj(config) || !skipped.length) return config;
  const gone = (group: string, path: unknown) => typeof path === "string" && skipped.some((s) => s.condition === group && s.file === (path.split(/[\\/]/).pop() ?? ""));
  const trimmed = (o: unknown) => {
    if (!isObj(o) || !Array.isArray(o.groups)) return o;
    const groups = o.groups.map((g) => (isObj(g) && Array.isArray(g.stacks) ? { ...g, stacks: g.stacks.filter((st) => !(isObj(st) && gone(String(g.name ?? ""), st.path))) } : g));
    return { ...o, groups };
  };
  return { ...config, resolved: trimmed(config.resolved), manifest: trimmed(config.manifest) };
}
