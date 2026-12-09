// Small pictures of stacks, for Explore's rail and Recent screen. Each is drawn
// once from the stack's projection and kept in this browser as a ~4 KB JPEG data
// URL, so a stack is read for its picture at most once. Pictures are fetched one
// at a time (each can mean reading a whole stack), the open stack's first.

import { useSyncExternalStore } from "react";
import { safeLocalStorage } from "./storage";

// v2: a plane with the most contrast, no longer the (washed-out) projection
export const THUMBS_KEY = "fluorostats.thumbs.v2";
export const THUMBS_MAX = 48;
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

const listeners = new Set<() => void>();
let snapshot: Thumbs | null = null;

const current = () => (snapshot ??= readThumbs(safeLocalStorage()));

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

const queue: { path: string; url: string }[] = [];
const pending = new Set<string>();
/** Stacks whose picture could not be drawn this session: not asked for again. */
const failed = new Set<string>();
let busy = false;

/** Fetch the next queued picture, one at a time. */
function pump(): void {
  const next = busy ? undefined : queue.shift();
  if (!next) return;
  busy = true;
  const img = new Image();
  const done = (url: string | null) => {
    pending.delete(next.path);
    if (url) saveThumb(next.path, url);
    else failed.add(next.path);
    busy = false;
    listeners.forEach((l) => l());
    pump();
  };
  img.onload = () => done(drawThumb(img));
  img.onerror = () => done(null);
  img.src = next.url;
}

/** Ask for `path`'s picture from the projection at `url`, unless it is stored, queued or failed;
    `first` puts it ahead of the rest (the open stack). */
export function requestThumb(path: string, url: string, first = false): void {
  if (current()[path] || pending.has(path) || failed.has(path)) return;
  pending.add(path);
  if (first) queue.unshift({ path, url });
  else queue.push({ path, url });
  listeners.forEach((l) => l());
  pump();
}

/** Whether `path`'s picture is on its way. */
export const useThumbPending = (path: string): boolean => useSyncExternalStore(subscribe, () => pending.has(path));

/** Draw `src` centre-cropped into a square and return it as a small JPEG data URL. */
export function drawThumb(img: HTMLImageElement, size = THUMB_SIZE): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx || !img.naturalWidth || !img.naturalHeight) return null;
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
  return canvas.toDataURL("image/jpeg", 0.72);
}
