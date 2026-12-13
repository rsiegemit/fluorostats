// Command palette logic: fuzzy matching and ranking, grouping, and the recent
// stacks list kept in the browser.

export interface Match {
  score: number;
  /** Indices in the text of the matched characters (for highlighting). */
  indices: number[];
}

const isBoundary = (text: string, i: number) => i === 0 || /[\s/\\_\-.()[\]]/.test(text[i - 1]!);

function isSubsequence(q: string, t: string, from: number): boolean {
  let at = from;
  for (const ch of q) {
    const i = t.indexOf(ch, at);
    if (i < 0) return false;
    at = i + 1;
  }
  return true;
}

/**
 * The fuzzy match's scoring. A substring: a base, a bonus per character and for starting a
 * word, less its offset up to a cap. A scattered match: a point per character, a bonus for
 * continuing a run and for a word start, less half a point per skipped character (capped
 * per gap), less a quarter point per character before the first (capped); initials score as
 * a word-start substring. A match only in the detail or keywords counts at a share of its score.
 */
export const SCORE = {
  substring: { base: 60, perChar: 6, wordStart: 40, offsetCap: 30 },
  scattered: { perChar: 1, run: 5, wordStart: 12, gapPenalty: 0.5, gapCap: 6, leadPenalty: 0.25, leadCap: 20, initials: 60 },
  detailShare: 0.6,
} as const;

/**
 * Subsequence fuzzy match. Every query character (spaces ignored) must appear in
 * order, and each run of them that is not a substring of the text must start a word
 * ("plsa" for "Plan sample size"; never "plan" strewn through "Hydrogel permeability").
 * A substring starting a word ranks first, then initials ("rr" for "Recent runs") and
 * substrings inside words; runs of consecutive characters, word starts and an early
 * first match score higher. Null when the text does not match.
 */
export function fuzzyMatch(query: string, text: string): Match | null {
  const q = query.toLowerCase().replace(/\s+/g, "");
  if (!q) return { score: 0, indices: [] };
  const t = text.toLowerCase();

  // Exact substring: best case, scored by position and word-start.
  const at = t.indexOf(q);
  if (at >= 0) {
    const indices = Array.from({ length: q.length }, (_, k) => at + k);
    const s = SCORE.substring;
    return { score: s.base + q.length * s.perChar + (isBoundary(text, at) ? s.wordStart : 0) - Math.min(at, s.offsetCap), indices };
  }

  const sc = SCORE.scattered;
  const indices: number[] = [];
  let score = 0;
  let from = 0;
  for (let k = 0; k < q.length; k += 1) {
    const ch = q[k]!;
    let i = t.indexOf(ch, from);
    if (i < 0) return null;
    const prev = indices[indices.length - 1];
    // Not continuing a run: prefer a later word-start occurrence if the rest still matches after it.
    if (prev === undefined || i !== prev + 1) {
      for (let j = i; j >= 0; j = t.indexOf(ch, j + 1)) {
        if (isBoundary(text, j) && isSubsequence(q.slice(k + 1), t, j + 1)) {
          i = j;
          break;
        }
      }
      // a run that starts mid-word is letters strewn through the text, not what was typed
      if (!isBoundary(text, i)) return null;
    }
    const last = indices[indices.length - 1];
    score += sc.perChar;
    if (last !== undefined && i === last + 1) score += sc.run;
    if (isBoundary(text, i)) score += sc.wordStart;
    if (last !== undefined) score -= Math.min(i - last - 1, sc.gapCap) * sc.gapPenalty;
    indices.push(i);
    from = i + 1;
  }
  // Initials ("rr" for "Recent runs") rank with a word-start substring.
  const initials = q.length > 1 && indices.every((i) => isBoundary(text, i)) ? sc.initials : 0;
  return { score: score + initials - Math.min(indices[0]!, sc.leadCap) * sc.leadPenalty, indices };
}

export interface PaletteItem {
  id: string;
  group: string;
  title: string;
  /** Searched too, shown muted (a path, the analysis, a status). */
  detail?: string;
  /** Extra search words that are not shown. */
  keywords?: string;
}

export interface Ranked<T extends PaletteItem> {
  item: T;
  match: Match;
}

/**
 * A query against an item's hidden words (its detail and keywords): every word of the query must start a word
 * there ("lambda", "volume fraction"), never letters scattered through a long list, which would match nearly anything.
 */
export function wordsMatch(query: string, text: string, whole = false): Match | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return { score: 0, indices: [] };
  const t = ` ${text.toLowerCase().replace(/[\s/\\_\-.()[\],;:]+/g, " ")} `;
  return words.every((w) => t.includes(whole ? ` ${w} ` : ` ${w}`)) ? { score: SCORE.substring.base + words.join("").length * SCORE.substring.perChar, indices: [] } : null;
}

/**
 * The items matching a query, best first (ties keep their given order). Once some item's name matches, the
 * others' hidden words must hold the query's words whole: "plan" finds Plan sample size, never an analysis
 * because its help mentions "planes"; with no name matching, a word's start is enough ("lamb" for λ).
 */
export function rank<T extends PaletteItem>(items: readonly T[], query: string): Ranked<T>[] {
  const out: (Ranked<T> & { order: number })[] = [];
  const titles = items.map((item) => fuzzyMatch(query, item.title));
  const named = titles.some((m) => m !== null && m.indices.length > 0);
  items.forEach((item, order) => {
    const title = titles[order];
    const extra = wordsMatch(query, `${item.detail ?? ""} ${item.keywords ?? ""}`, named);
    if (title) out.push({ item, match: title, order });
    else if (extra) out.push({ item, match: { score: extra.score * SCORE.detailShare, indices: [] }, order });
  });
  return out.sort((a, b) => b.match.score - a.match.score || a.order - b.order).map(({ item, match }) => ({ item, match }));
}

export interface Group<T extends PaletteItem> {
  name: string;
  entries: Ranked<T>[];
  /** How many items matched in the group, shown or not ("8 of 12"). */
  total: number;
}

/**
 * Ranked items as groups, each capped at `PALETTE_ROWS`. With no query, groups keep the given order; with
 * one, groups are ordered by their best match. A group the
 * user asked to see whole (`whole`, by name) is never capped.
 */
/** Rows a group shows before its "and N more" row: fewer with no query (every group in view), more for a query. */
export const PALETTE_ROWS = { idle: 5, query: 8 } as const;

export function groupRanked<T extends PaletteItem>(ranked: Ranked<T>[], query: string, whole: ReadonlySet<string> = new Set()): Group<T>[] {
  const groups = new Map<string, Ranked<T>[]>();
  for (const r of ranked) {
    const g = groups.get(r.item.group) ?? [];
    groups.set(r.item.group, [...g, r]);
  }
  const limit = query.trim() ? PALETTE_ROWS.query : PALETTE_ROWS.idle;
  return [...groups.entries()].map(([name, entries]) => ({ name, entries: whole.has(name) ? entries : entries.slice(0, limit), total: entries.length }));
}

/** Text split into plain and highlighted runs for the matched indices. */
export function highlight(text: string, indices: readonly number[]): { text: string; hit: boolean }[] {
  const set = new Set(indices);
  const runs: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const hit = set.has(i);
    const last = runs[runs.length - 1];
    if (last && last.hit === hit) runs[runs.length - 1] = { text: last.text + text[i], hit };
    else runs.push({ text: text[i]!, hit });
  }
  return runs;
}

/** Next active index for ↑/↓, wrapping around. */
export const step = (index: number, delta: number, count: number) =>
  count === 0 ? -1 : (((index + delta) % count) + count) % count;

// --- recent stacks -------------------------------------------------------------

export const RECENT_KEY = "fluorostats.recentStacks";
export const RECENT_MAX = 12;
/** The dataset folders opened as such (⌘O, a drop, Open With), newest first: Open Recent's Datasets. */
export const RECENT_DATASETS_KEY = "fluorostats.recentDatasets";

/** A recent list with `path` moved to the front (deduplicated, capped). */
export const withRecent = (list: readonly string[], path: string, max = RECENT_MAX) =>
  [path, ...list.filter((p) => p !== path)].slice(0, max);

export function readRecent(storage: Pick<Storage, "getItem"> | undefined, key = RECENT_KEY): string[] {
  try {
    const raw = storage?.getItem(key);
    const value: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export function writeRecent(storage: Pick<Storage, "setItem"> | undefined, list: readonly string[], key = RECENT_KEY) {
  try {
    storage?.setItem(key, JSON.stringify(list));
  } catch {
    /* storage full or blocked: the list just is not remembered */
  }
}
