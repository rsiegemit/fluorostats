// Stack thumbnails: each stack's plane with the most contrast, drawn by the server. Each makes the
// server read the whole stack, so only a few are asked for at once (a lab PC's
// memory), and each is fetched once per page and kept as an object URL.

import { useEffect, useState } from "react";
import { api } from "@/api/client";
import { markUnreadable } from "./unreadable";

/** Longest side of a thumbnail, in image pixels (a 96 px tile on a 2x screen, rounded up). */
export const THUMB_PX = 192;
/** Stacks read at once for thumbnails. */
const AT_ONCE = 2;

const done = new Map<string, Promise<string | null>>();
const waiting: (() => void)[] = [];
let running = 0;

function next() {
  if (running >= AT_ONCE) return;
  const start = waiting.shift();
  if (!start) return;
  running += 1;
  start();
}

async function fetchThumb(url: string, path: string): Promise<string | null> {
  try {
    const res = await fetch(url, { credentials: "same-origin" });
    // 204: the server cannot read the stack; the tile says so (unreadable.ts), not a broken picture
    if (res.status === 204) markUnreadable(path);
    return res.ok && res.status !== 204 ? URL.createObjectURL(await res.blob()) : null;
  } catch {
    return null; // unreadable stack or no server: the tile shows its empty square
  }
}

/** The object URL of a thumbnail (null when it cannot be drawn), queued behind the others. */
export function loadThumb(url: string, path: string): Promise<string | null> {
  const known = done.get(url);
  if (known) return known;
  const promise = new Promise<string | null>((resolve) => {
    waiting.push(() => {
      void fetchThumb(url, path).then((src) => {
        running -= 1;
        resolve(src);
        next();
      });
    });
    next();
  });
  done.set(url, promise);
  return promise;
}

/** A stack's thumbnail for `channel`, once drawn; undefined while waiting, null when it cannot be. */
export function useThumb(path: string | null, channel: number): string | null | undefined {
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!path) return setSrc(null);
    let live = true;
    setSrc(undefined);
    void loadThumb(api.thumbUrl(path, channel, THUMB_PX), path).then((s) => live && setSrc(s));
    return () => {
      live = false;
    };
  }, [path, channel]);
  return src;
}
