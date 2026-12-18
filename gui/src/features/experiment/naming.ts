// Default names: the experiment title, where results go, where it is saved.

import { distinctNames, withoutSharedPrefix } from "@/lib/distinctNames";
import { dirname } from "@/lib/format";
import { NEST_SEPARATOR } from "./fill";
import { APP_NAME } from "@/lib/appName";
import type { Draft } from "./draft";

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-12-08": unambiguous in every lab's locale. */
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;


/** Four lower-case letters or digits, so two runs started in the same second still differ. */
export const shortSuffix = (random: () => number = Math.random) =>
  Array.from({ length: 4 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(random() * 36) % 36]).join("");

/**
 * The results folder made inside a chosen folder: "FluoroStats depth 2026-12-08 143207 k3f9".
 * Unique per run; the server still picks a free sibling if it exists, and the
 * job's own output_dir is the folder actually used.
 */
export const outputFolderName = (kind: string, d: Date, suffix: string = shortSuffix()) =>
  `${APP_NAME} ${kind} ${isoDate(d)} ${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())} ${suffix}`;

/** The longest results-folder name taken from a run's name, in characters. */
const RUN_FOLDER_CHARS = 100;

/** A run's name as a folder name: what no file system takes (/ \ : * ? " < > | and control characters) as a space, no
    leading or trailing dot or space, at most `RUN_FOLDER_CHARS`; "" when nothing is left. */
export const folderSafe = (name: string) =>
  name
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, RUN_FOLDER_CHARS)
    .replace(/^[\s.]+|[\s.]+$/g, "");

/** The results folder made inside a chosen folder: named as the run is ("Gel set — Dye penetration"), so the folder, the
    run's name and its zip agree; the server takes "… 2" when one of that name is there. Without a name, `outputFolderName`. */
export const runFolderName = (title: string | null | undefined, kind: string, d: Date, suffix: string) => folderSafe(title ?? "") || outputFolderName(kind, d, suffix);

export const joinPath = (folder: string, name: string) => `${folder.replace(/[\\/]+$/, "")}/${name}`;

/** The deepest folder that holds every path, or null for none. */
export function commonFolder(paths: string[]): string | null {
  if (!paths.length) return null;
  const parts = paths.map((p) => dirname(p).split("/"));
  const first = parts[0]!;
  let n = first.length;
  for (const p of parts.slice(1)) {
    let i = 0;
    while (i < n && i < p.length && p[i] === first[i]) i += 1;
    n = i;
  }
  const out = first.slice(0, n).join("/");
  return out || "/";
}

/** The folder an experiment belongs in: where it was filled from, else where its stacks are. */
export function dataFolder(draft: Draft): string | null {
  return draft.folder ?? commonFolder(draft.conditions.flatMap((c) => [...c.stacks.map((s) => s.path), ...c.blanks]));
}

export const SAVE_NAME = "fluorostats experiment.json";

/** Where "Save experiment" offers to write: the app's runs folder (`runs`), named after the dataset; never the dataset
    or a folder of pictures, which hold data (the server asks before a save there, `dataguard`). */
export function defaultSavePath(draft: Draft, runs: string | null): string | null {
  const folder = dataFolder(draft);
  const name = folder ? folder.split(/[\\/]/).filter(Boolean).pop() : undefined;
  return runs ? joinPath(runs, name ? `${name} experiment.json` : SAVE_NAME) : null;
}

/** What may part a condition's name from the rest of a stack's: a space, a rule, a dot or a bracket. */
const PARTING = /^[\s_\-–—·.()[\]（）]/;

/** A tile's caption without its condition's name in front, as the rail shows stacks: "Gel A day 1 (1)"
    under "Gel A day 1" reads "1", as "4h_1" under "4h" does. A name that only begins like the condition's ("Gel A day 12 2"), or
    is nothing more than it, is left whole. */
export function withoutCondition(name: string, condition: string): string {
  const c = condition.trim();
  if (!c || name.length <= c.length || name.slice(0, c.length).toLocaleLowerCase() !== c.toLocaleLowerCase()) return name;
  const rest = name.slice(c.length);
  if (!PARTING.test(rest)) return name;
  // a bracketed rest reads as what it brackets: "4h_1" and "12 h (1)" both read "1" under their conditions
  const shown = rest.replace(/^[\s_\-–—·.]+/, "").replace(/^[([（]\s*([^()[\]（）]+?)\s*[)\]）]$/u, "$1");
  return shown || name;
}

/** `names` without the leading words they all share ("dextran 1", "dextran 3 better" read "1", "3 better"), so captions
    too narrow for the whole name keep what tells them apart; unchanged for fewer than two names. A word ends at a space, "_", "-" or ".". A name that starts otherwise (a blank named "control" beside
    "dextran 1", "dextran 2") is left whole while the others still drop their shared words, unless two would then read alike. */
export function withoutSharedWords(names: readonly string[]): string[] {
  if (names.length < 2) return [...names];
  const firstWord = (n: string) => n.split(/[\s_.-]/)[0]!;
  const counts = new Map<string, number>();
  for (const n of names) counts.set(firstWord(n), (counts.get(firstWord(n)) ?? 0) + 1);
  const [lead, many] = [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best));
  if (many < 2 || !lead) return [...names];
  // whole words, one rule for every row: a name that is only the shared words stays whole ("Dextran" beside "Dextran
  // deep"), and a copy's number keeps the word before it ("deep (1)", never "(1)") (r15 paper L18)
  const words = (n: string) => n.match(/[^\s_.-]+[\s_.-]*/g) ?? [n];
  const bare = (w: string) => w.replace(/[\s_.-]+$/, "");
  const group = names.filter((n) => firstWord(n) === lead).map(words);
  let k = 0;
  while (group.every((w) => k < w.length && bare(w[k]!) === bare(group[0]![k]!))) k++;
  // fewer shared words where that leaves every name something ("1", "1_2"), else a name of the shared words alone stays whole
  while (k > 1 && group.some((w) => w.length <= k)) k--;
  const drop = (n: string) => {
    const w = words(n);
    const rest = w.slice(k).join("");
    if (!rest) return n;
    return /^\(\d+\)$/.test(rest.trim()) ? w.slice(k - 1).join("") : rest;
  };
  const rest = names.map((n) => (firstWord(n) === lead ? drop(n) : n));
  return new Set(rest).size === new Set(names).size ? rest : [...names];
}

/** A stack named with its condition, the condition once: "Gelatin dextran 1" for "dextran 1" and for "Gelatin dextran 1" in Gelatin. */
export const inCondition = (name: string, condition: string): string =>
  !condition.trim() || withoutCondition(name, condition) !== name ? name : `${condition.trim()} ${name}`;

/** About as many characters of a condition's name as a closed menu shows beside its chevron (15 px strong). */
const CONDITION_NAME_CHARS = 16;

/** About as many characters of a condition's name as its header shows beside its dot and remove button when the name
    column is at its widest (`--name-col-max`, 15 px strong): a name cut here is whole in the box a narrower window gives it. */
export const HEADER_NAME_CHARS = 26;

/** The conditions' names as shown where they are cut (a condition's header, a closed menu), each to `max` characters: each cut so it
    stays apart from the others ("Primary…vehicle", "Primary…per mL"), never two alike; short names whole; the start
    every name shares ("_immuno_14D › ") goes first, as the folder it came from says it. */
export const shownConditionNames = (names: readonly string[], max = CONDITION_NAME_CHARS): string[] =>
  distinctNames(names.length > 1 && names.every((n) => n.includes(NEST_SEPARATOR)) ? withoutSharedPrefix(names) : names, max);
