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
 * Subsequence fuzzy match. Every query character (spaces ignored) must appear in
 * order. A substring starting a word ranks first, then initials ("rr" for
 * "Recent runs") and substrings inside words; runs of consecutive characters,
 * word starts and an early first match score higher. Null when the text does not match.
 */
export function fuzzyMatch(query: string, text: string): Match | null {
  const q = query.toLowerCase().replace(/\s+/g, "");
  if (!q) return { score: 0, indices: [] };
  const t = text.toLowerCase();

  // Exact substring: best case, scored by position and word-start.
  const at = t.indexOf(q);
  if (at >= 0) {
    const indices = Array.from({ length: q.length }, (_, k) => at + k);
    return { score: 60 + q.length * 6 + (isBoundary(text, at) ? 40 : 0) - Math.min(at, 30), indices };
  }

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
    }
    const last = indices[indices.length - 1];
    score += 1;
    if (last !== undefined && i === last + 1) score += 5;
    if (isBoundary(text, i)) score += 12;
    if (last !== undefined) score -= Math.min(i - last - 1, 6) * 0.5;
    indices.push(i);
    from = i + 1;
  }
  // Initials ("rr" for "Recent runs") rank with a word-start substring.
  const initials = q.length > 1 && indices.every((i) => isBoundary(text, i)) ? 60 : 0;
  return { score: score + initials - Math.min(indices[0]!, 20) * 0.25, indices };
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
export function wordsMatch(query: string, text: string): Match | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return { score: 0, indices: [] };
  const t = ` ${text.toLowerCase().replace(/[\s/\\_\-.()[\],;:]+/g, " ")}`;
  return words.every((w) => t.includes(` ${w}`)) ? { score: 60 + words.join("").length * 6, indices: [] } : null;
}

/** The items matching a query, best first (ties keep their given order). */
export function rank<T extends PaletteItem>(items: readonly T[], query: string): Ranked<T>[] {
  const out: (Ranked<T> & { order: number })[] = [];
  items.forEach((item, order) => {
    const title = fuzzyMatch(query, item.title);
    const extra = wordsMatch(query, `${item.detail ?? ""} ${item.keywords ?? ""}`);
    if (title) out.push({ item, match: title, order });
    else if (extra) out.push({ item, match: { score: extra.score * 0.6, indices: [] }, order });
  });
  return out.sort((a, b) => b.match.score - a.match.score || a.order - b.order).map(({ item, match }) => ({ item, match }));
}

export interface Group<T extends PaletteItem> {
  name: string;
  entries: Ranked<T>[];
}

/**
 * Ranked items as groups. With no query, groups keep the given order and each is
 * capped at `perGroup`; with one, groups are ordered by their best match.
 */
export function groupRanked<T extends PaletteItem>(ranked: Ranked<T>[], query: string, perGroup = 6): Group<T>[] {
  const groups = new Map<string, Ranked<T>[]>();
  for (const r of ranked) {
    const g = groups.get(r.item.group) ?? [];
    groups.set(r.item.group, [...g, r]);
  }
  const limit = query.trim() ? 8 : perGroup;
  return [...groups.entries()].map(([name, entries]) => ({ name, entries: entries.slice(0, limit) }));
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
