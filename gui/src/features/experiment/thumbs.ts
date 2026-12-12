// Stack thumbnails: each stack's plane with the most contrast, every channel painted in its stage
// colour (lib/thumbPicture). Each makes the
// server read the whole stack, so only a few are asked for at once (a lab PC's
// memory), and each is fetched once per page and kept as an object URL. A stack the server
// cannot read comes back without a picture and with why, which Experiment says before a run.

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { api } from "@/api/client";
import type { Imaging } from "@/api/types";
import { fetchPicture } from "@/lib/thumbPicture";
import { forgetHeaders } from "./headers";
import { forgetValidations } from "./useValidation";
import { plainMessage } from "@/lib/plainMessage";
import { OUTSIDE_READABLE } from "@/lib/copy";

/** Longest side of a thumbnail, in image pixels (a 96 px tile on a 2x screen, rounded up). */
export const THUMB_PX = 192;
/** Stacks read at once for thumbnails. */
const AT_ONCE = 2;
/** Header of the server's 204 for a stack it cannot read: why, percent-encoded. */
const UNREADABLE_HEADER = "X-Unreadable";
/** Said when the server gives no reason. */
const NO_REASON = "it cannot be read";
/** Why, for the server's refusals of a picture by their HTTP status. */
const REFUSED: Record<number, string> = { 403: `it is ${OUTSIDE_READABLE}`, 404: "it is no longer there" };
/** Header of a thumbnail saying how its stack was imaged (`stacks.imaging`), percent-encoded JSON. */
const IMAGING_HEADER = "X-Imaging";

export type { Imaging };

const done = new Map<string, Promise<string | null>>();
/** The pictures not yet asked for, by stack, in the order they will be (`seen` moves one to the front). */
const waiting: { path: string; start: () => void }[] = [];
let running = 0;
/** Why each stack asked for could not be read, by path (the server's reason, from its thumbnail). */
let unreadable: ReadonlyMap<string, string> = new Map();
/** The stacks whose thumbnail was drawn: read by the server, so their metadata can be asked for without an error. */
let readable: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

function next() {
  if (running >= AT_ONCE) return;
  const first = waiting.shift();
  if (!first) return;
  running += 1;
  first.start();
}

function noteUnreadable(path: string, reason: string | null) {
  if (reason === null && !unreadable.has(path)) return;
  const copy = new Map(unreadable);
  if (reason === null) copy.delete(path);
  else copy.set(path, reason);
  unreadable = copy;
  listeners.forEach((l) => l());
}

/** How each stack drawn was imaged (its thumbnail's `X-Imaging`, `stacks.imaging`), by path. */
let imaged: ReadonlyMap<string, Imaging> = new Map();

function noteImaging(path: string, header: string | null) {
  if (!header) return;
  try {
    imaged = new Map([...imaged, [path, JSON.parse(decodeURIComponent(header)) as Imaging]]);
  } catch {
    return; // a header this page cannot read: the checks it feeds stay silent
  }
  listeners.forEach((l) => l());
}

async function fetchThumb(path: string, url: string): Promise<string | null> {
  try {
    const { src, status, headers } = await fetchPicture(url, THUMB_PX);
    // 204: the server could not read the stack, and its header says why (never a broken picture); any other refusal
    // (a file gone, or one it may not read) is said too, so the check never waits for it
    const why = status === 204 ? (headers.get(UNREADABLE_HEADER) ?? "") : status === 200 ? null : (REFUSED[status] ?? "");
    noteUnreadable(path, why === null ? null : plainMessage(decodeURIComponent(why)) || NO_REASON);
    if (status === 200) noteImaging(path, headers.get(IMAGING_HEADER));
    if (status === 200 && !readable.has(path)) {
      readable = new Set([...readable, path]);
      listeners.forEach((l) => l());
    }
    return src;
  } catch (e) {
    // the page being left (`fetchPicture`): not a picture that failed, so asked for again if the page comes back
    if (e instanceof DOMException && e.name === "AbortError") done.delete(path);
    return null; // no server: the tile shows its empty square
  }
}

/** A tile now on screen: its picture is asked for before the ones still out of sight (a folder of hundreds fills from
    what is shown, not from its first stack down). */
export function seen(path: string): void {
  const at = waiting.findIndex((w) => w.path === path);
  if (at > 0) waiting.unshift(...waiting.splice(at, 1));
}


/** A stack's picture, every channel in its stage colour (null when it cannot be drawn), queued behind the others. */
export function loadThumb(path: string): Promise<string | null> {
  const known = done.get(path);
  if (known) return known;
  const promise = new Promise<string | null>((resolve) => {
    waiting.push({
      path,
      start: () =>
        void fetchThumb(path, api.pictureUrl(path, THUMB_PX)).then((src) => {
          running -= 1;
          resolve(src);
          next();
        }),
    });
    next();
  });
  done.set(path, promise);
  return promise;
}

/** Ask the server again about these stacks (files fixed in place since): their thumbnails are drawn afresh. */
export function recheck(paths: readonly string[]): void {
  forgetHeaders(paths);
  forgetValidations();
  for (const key of [...done.keys()]) if (paths.includes(key)) done.delete(key);
  const copy = new Map(unreadable);
  paths.forEach((p) => copy.delete(p));
  unreadable = copy;
  readable = new Set([...readable].filter((p) => !paths.includes(p)));
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/**
 * Which of `paths` the server cannot read, with why, by path, and which it has read. Each is asked for its
 * picture (the one its tile draws, so the two are one request), whether or not its tile is drawn.
 */
export function useStackReads(paths: readonly string[]): { unreadable: ReadonlyMap<string, string>; readable: ReadonlySet<string> } {
  const all = useSyncExternalStore(subscribe, () => unreadable);
  const read = useSyncExternalStore(subscribe, () => readable);
  const key = paths.join("\n");
  useEffect(() => {
    // `all` changes after a recheck too: the stacks dropped from the cache are asked for again
    if (key) key.split("\n").forEach((p) => void loadThumb(p));
  }, [key, all]);
  return useMemo(() => {
    const mine = key ? key.split("\n") : [];
    return { unreadable: new Map(mine.flatMap((p) => (all.has(p) ? [[p, all.get(p)!] as const] : []))), readable: new Set(mine.filter((p) => read.has(p))) };
  }, [key, all, read]);
}

/** How each of `paths` was imaged, as far as drawn (by `useStackReads`): asks for nothing itself. */
export function useImaging(paths: readonly string[]): ReadonlyMap<string, Imaging> {
  const all = useSyncExternalStore(subscribe, () => imaged);
  const key = paths.join("\n");
  return useMemo(() => new Map((key ? key.split("\n") : []).flatMap((p) => (all.has(p) ? [[p, all.get(p)!] as const] : []))), [key, all]);
}

/** Why each of `paths` the server could not read, as far as asked (by `useStackReads`): asks for nothing itself. */
export function useUnreadable(paths: readonly string[]): ReadonlyMap<string, string> {
  const all = useSyncExternalStore(subscribe, () => unreadable);
  const key = paths.join("\n");
  return useMemo(() => new Map((key ? key.split("\n") : []).flatMap((p) => (all.has(p) ? [[p, all.get(p)!] as const] : []))), [key, all]);
}

/** A stack's picture, once drawn; undefined while waiting, null when it cannot be. */
export function useThumb(path: string | null): string | null | undefined {
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!path) return setSrc(null);
    let live = true;
    setSrc(undefined);
    void loadThumb(path).then((s) => live && setSrc(s));
    return () => {
      live = false;
    };
  }, [path]);
  return src;
}
