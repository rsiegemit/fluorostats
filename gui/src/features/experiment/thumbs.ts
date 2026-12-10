// Stack thumbnails: each stack's plane with the most contrast, drawn by the server. Each makes the
// server read the whole stack, so only a few are asked for at once (a lab PC's
// memory), and each is fetched once per page and kept as an object URL. A stack the server
// cannot read comes back without a picture and with why, which Experiment says before a run.

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { api } from "@/api/client";

/** Longest side of a thumbnail, in image pixels (a 96 px tile on a 2x screen, rounded up). */
export const THUMB_PX = 192;
/** Stacks read at once for thumbnails. */
const AT_ONCE = 2;
/** Header of the server's 204 for a stack it cannot read: why, percent-encoded. */
const UNREADABLE_HEADER = "X-Unreadable";
/** Said when the server gives no reason. */
const NO_REASON = "it cannot be read";
/** Header of a thumbnail saying how its stack was imaged (`stacks.imaging`), percent-encoded JSON. */
const IMAGING_HEADER = "X-Imaging";

/** How a stack was imaged, as its thumbnail says (`stacks.imaging`). */
export interface Imaging {
  /** (C, Z, Y, X). */
  shape: [number, number, number, number];
  /** µm, (Z, Y, X). */
  voxel_um: [number, number, number];
  /** The voxel size was read from the file on every axis. */
  calibrated: boolean;
  channels: string[];
  /** The one value of the drawn channel when every voxel holds it (an all-zero stack), else null. */
  constant: number | null;
  /** The time points of a time-lapse file (1, or absent from an older server: not a time-lapse). */
  time_points?: number;
}

/** The channel thumbnails are drawn in: the analysis's tracer channel (0 when the setting is not a channel index). */
export const thumbChannel = (settings: Record<string, unknown>) => (typeof settings.channel === "number" ? settings.channel : 0);

const done = new Map<string, Promise<string | null>>();
const waiting: (() => void)[] = [];
let running = 0;
/** Why each stack asked for could not be read, by path (the server's reason, from its thumbnail). */
let unreadable: ReadonlyMap<string, string> = new Map();
/** The stacks whose thumbnail was drawn: read by the server, so their metadata can be asked for without an error. */
let readable: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

function next() {
  if (running >= AT_ONCE) return;
  const start = waiting.shift();
  if (!start) return;
  running += 1;
  start();
}

function noteUnreadable(path: string, reason: string | null) {
  if (reason === null && !unreadable.has(path)) return;
  const copy = new Map(unreadable);
  if (reason === null) copy.delete(path);
  else copy.set(path, reason);
  unreadable = copy;
  listeners.forEach((l) => l());
}

/** How each stack drawn was imaged (its thumbnail's `X-Imaging`, `stacks.imaging`), by path: the latest channel drawn. */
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
    const res = await fetch(url, { credentials: "same-origin" });
    // 204: the server could not read the stack, and its header says why (never a broken picture)
    const why = res.status === 204 ? (res.headers.get(UNREADABLE_HEADER) ?? "") : null;
    noteUnreadable(path, why === null ? null : decodeURIComponent(why) || NO_REASON);
    if (res.status === 200) noteImaging(path, res.headers.get(IMAGING_HEADER));
    if (res.status === 200 && !readable.has(path)) {
      readable = new Set([...readable, path]);
      listeners.forEach((l) => l());
    }
    return res.status === 200 ? URL.createObjectURL(await res.blob()) : null;
  } catch {
    return null; // no server: the tile shows its empty square
  }
}

const keyOf = (path: string, channel: number) => `${channel}\n${path}`;
const pathOf = (key: string) => key.slice(key.indexOf("\n") + 1);

/** The object URL of a stack's thumbnail in `channel` (null when it cannot be drawn), queued behind the others. */
export function loadThumb(path: string, channel: number): Promise<string | null> {
  const key = keyOf(path, channel);
  const known = done.get(key);
  if (known) return known;
  const promise = new Promise<string | null>((resolve) => {
    waiting.push(() => {
      void fetchThumb(path, api.thumbUrl(path, channel, THUMB_PX)).then((src) => {
        running -= 1;
        resolve(src);
        next();
      });
    });
    next();
  });
  done.set(key, promise);
  return promise;
}

/** Ask the server again about these stacks (files fixed in place since): their thumbnails are drawn afresh. */
export function recheck(paths: readonly string[]): void {
  for (const key of [...done.keys()]) if (paths.includes(pathOf(key))) done.delete(key);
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
 * thumbnail in `channel` (the one its tile draws, so the two are one request), whether or not its tile is drawn.
 */
export function useStackReads(paths: readonly string[], channel: number): { unreadable: ReadonlyMap<string, string>; readable: ReadonlySet<string> } {
  const all = useSyncExternalStore(subscribe, () => unreadable);
  const read = useSyncExternalStore(subscribe, () => readable);
  const key = paths.join("\n");
  useEffect(() => {
    // `all` changes after a recheck too: the stacks dropped from the cache are asked for again
    if (key) key.split("\n").forEach((p) => void loadThumb(p, channel));
  }, [key, channel, all]);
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

/** A stack's thumbnail for `channel`, once drawn; undefined while waiting, null when it cannot be. */
export function useThumb(path: string | null, channel: number): string | null | undefined {
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!path) return setSrc(null);
    let live = true;
    setSrc(undefined);
    void loadThumb(path, channel).then((s) => live && setSrc(s));
    return () => {
      live = false;
    };
  }, [path, channel]);
  return src;
}
