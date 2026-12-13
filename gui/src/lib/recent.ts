// The lists of stacks and datasets opened before, newest first, kept in the browser's storage.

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
