// Small pictures of stacks, for Explore's rail and Recent screen. Each is drawn
// once from the stack's projection and kept in this browser as a ~4 KB JPEG data
// URL, so a stack is read for its picture at most once. Pictures are fetched one
// at a time (each can mean reading a whole stack), the open stack's first.

import { useSyncExternalStore } from "react";
import { safeLocalStorage } from "./storage";
import { fetchPicture } from "./thumbPicture";

// v3: every channel in its stage colour, no longer one channel in grey (v2: a plane with the most
// contrast, no longer the washed-out projection)
export const THUMBS_KEY = "fluorostats.thumbs.v3";
const THUMBS_MAX = 48;
/** Pixels on a side: twice the largest tile it is shown in. */
export const THUMB_SIZE = 112;

type Thumbs = Record<string, string>;

export function readThumbs(storage: Pick<Storage, "getItem"> | undefined): Thumbs {
  try {
    const value: unknown = JSON.parse(storage?.getItem(THUMBS_KEY) ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).filter((e): e is [string, string] => typeof e[1] === "string"))
      : {};
  } catch {
    return {};
  }
}

/** `thumbs` with `path` set to `url` as the newest, the oldest dropped past `max`. */
export function withThumb(thumbs: Thumbs, path: string, url: string, max = THUMBS_MAX): Thumbs {
  const rest = Object.entries(thumbs).filter(([p]) => p !== path);
  return Object.fromEntries([...rest, [path, url] as const].slice(-max));
}

/** Remove the pictures kept under an earlier `THUMBS_KEY`: nothing reads them, yet the desktop app's prefs file kept them. */
export function dropOldThumbs(storage: Storage | undefined): void {
  if (!storage) return;
  const old = Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((k): k is string => !!k && /^fluorostats\.thumbs\.v\d+$/.test(k) && k !== THUMBS_KEY);
  old.forEach((k) => storage.removeItem(k));
}

const listeners = new Set<() => void>();
let snapshot: Thumbs | null = null;

const current = () => {
  if (snapshot) return snapshot;
  dropOldThumbs(safeLocalStorage());
  return (snapshot = readThumbs(safeLocalStorage()));
};

export function saveThumb(path: string, url: string, storage: Pick<Storage, "setItem"> | undefined = safeLocalStorage()): void {
  snapshot = withThumb(current(), path, url);
  try {
    storage?.setItem(THUMBS_KEY, JSON.stringify(snapshot));
  } catch {
    /* storage full or blocked: the picture lasts for this session only */
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Every stored picture, by stack path; re-renders when one is added. */
export const useThumbs = (): Thumbs => useSyncExternalStore(subscribe, current);

/** Where the stacks whose picture could not be drawn are kept, so an unreadable stack is asked for once, not on every page. */
export const UNREADABLE_KEY = "fluorostats.thumbs.unreadable.v1";

/** The stacks stored as unreadable. */
export function readUnreadable(storage: Pick<Storage, "getItem"> | undefined): string[] {
  try {
    const value: unknown = JSON.parse(storage?.getItem(UNREADABLE_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((p): p is string => typeof p === "string") : [];
  } catch {
    return [];
  }
}

const queue: { path: string; url: string }[] = [];
const pending = new Set<string>();
/** Stacks whose picture could not be drawn: not asked for again, in this session or the next. */
let failedSet: Set<string> | null = null;
const failed = () => (failedSet ??= new Set(readUnreadable(safeLocalStorage())));

function markUnreadable(path: string, storage: Pick<Storage, "setItem"> | undefined = safeLocalStorage()): void {
  failed().add(path);
  try {
    storage?.setItem(UNREADABLE_KEY, JSON.stringify([...failed()].slice(-THUMBS_MAX)));
  } catch {
    /* storage full or blocked: it is not asked for again this session */
  }
}
let busy = false;

/** Fetch the next queued picture, one at a time. A stack the server cannot read (204) is kept as
    unreadable; a picture the browser could not draw, or a server that did not answer, is simply
    not stored, and asked for again on the next page. */
function pump(): void {
  const next = busy ? undefined : queue.shift();
  if (!next) return;
  busy = true;
  const done = (url: string | null, unreadable: boolean) => {
    pending.delete(next.path);
    if (url) saveThumb(next.path, url);
    else if (unreadable) markUnreadable(next.path);
    busy = false;
    listeners.forEach((l) => l());
    pump();
  };
  fetchPicture(next.url, THUMB_SIZE).then(
    ({ src, status }) => done(src, status === 204),
    () => done(null, false),
  );
}

/** Ask for `path`'s picture from the all-channel thumbnail at `url`, unless it is stored, queued or failed;
    `first` puts it ahead of the rest (the open stack). */
export function requestThumb(path: string, url: string, first = false): void {
  if (current()[path] || pending.has(path) || failed().has(path)) return;
  pending.add(path);
  if (first) queue.unshift({ path, url });
  else queue.push({ path, url });
  listeners.forEach((l) => l());
  pump();
}

/** Whether `path` could not be read for its picture (it is shown as unreadable, and not asked for again). */
export const useThumbFailed = (path: string): boolean => useSyncExternalStore(subscribe, () => failed().has(path));

/** Whether `path`'s picture is on its way. */
export const useThumbPending = (path: string): boolean => useSyncExternalStore(subscribe, () => pending.has(path));
