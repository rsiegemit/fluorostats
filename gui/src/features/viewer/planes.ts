// Fetching and decoding the server's 8-bit grayscale PNG planes, with a byte-
// bounded LRU of decoded planes and de-duplicated, throttled prefetching so
// scrubbing through depth is instant.

import { httpWords } from "@/api/httpWords";
import { useEffect, useState } from "react";
import { Lru } from "./lru";
import { cannotDecode } from "@/lib/hostCopy";

export interface Plane {
  data: Uint8Array;
  width: number;
  height: number;
}

const cache = new Lru<Plane>(160 * 1024 * 1024, (p) => p.data.byteLength);
const inflight = new Map<string, Promise<Plane>>();

export class PlaneError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

let scratch: OffscreenCanvas | HTMLCanvasElement | null = null;

function context(w: number, h: number) {
  if (!scratch) scratch = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : document.createElement("canvas");
  if (scratch.width < w) scratch.width = w;
  if (scratch.height < h) scratch.height = h;
  const ctx = scratch.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) throw new PlaneError(0, cannotDecode());
  return ctx;
}

async function decode(blob: Blob): Promise<Plane> {
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const { width, height } = bmp;
  const ctx = context(width, height);
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4]!;
  return { data, width, height };
}

async function fetchPlane(url: string): Promise<Plane> {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) {
    let message = httpWords(res.status); // never the bare status line
    try {
      const body = await res.json();
      if (typeof body?.detail === "string") message = body.detail;
    } catch {
      /* not JSON */
    }
    throw new PlaneError(res.status, message);
  }
  return decode(await res.blob());
}

/** A decoded plane if it is already cached. */
const peekPlane = (url: string) => cache.get(url);

/** A decoded plane, from the cache or the server (one request per URL at a time). */
function loadPlane(url: string): Promise<Plane> {
  const hit = cache.get(url);
  if (hit) return Promise.resolve(hit);
  let p = inflight.get(url);
  if (!p) {
    p = fetchPlane(url)
      .then((plane) => {
        cache.set(url, plane);
        return plane;
      })
      .finally(() => inflight.delete(url));
    inflight.set(url, p);
  }
  return p;
}

const queue: string[] = [];
let active = 0;
const MAX_PREFETCH = 3;

function pump() {
  while (active < MAX_PREFETCH && queue.length) {
    const url = queue.shift()!;
    if (cache.has(url) || inflight.has(url)) continue;
    active += 1;
    loadPlane(url)
      .catch(() => undefined)
      .finally(() => {
        active -= 1;
        pump();
      });
  }
}

/** Warm the cache with planes the user is likely to look at next (replaces the old queue). */
export function prefetch(urls: string[]): void {
  queue.length = 0;
  for (const u of urls) if (!cache.has(u) && !inflight.has(u)) queue.push(u);
  pump();
}

export interface PlanesState {
  planes: (Plane | null)[];
  loading: boolean;
  error: PlaneError | null;
}

/** The planes for `urls` (null entries stay null). While new planes load, the
    previous ones stay on screen so scrubbing never flashes black. */
export function usePlanes(urls: (string | null)[]): PlanesState {
  const key = urls.join("\n");
  const cached = urls.map((u) => (u ? (peekPlane(u) ?? undefined) : null));
  const allCached = cached.every((p) => p !== undefined);
  const [state, setState] = useState<{ key: string; planes: (Plane | null)[]; error: PlaneError | null }>({
    key: "",
    planes: [],
    error: null,
  });

  useEffect(() => {
    let live = true;
    const list = key ? key.split("\n") : [];
    Promise.all(list.map((u) => (u ? loadPlane(u) : Promise.resolve(null))))
      .then((planes) => live && setState({ key, planes, error: null }))
      .catch((e: unknown) => {
        if (!live) return;
        const err = e instanceof PlaneError ? e : new PlaneError(0, e instanceof Error ? e.message : String(e));
        setState((s) => ({ ...s, key, error: err }));
      });
    return () => {
      live = false;
    };
  }, [key]);

  if (allCached) return { planes: cached as (Plane | null)[], loading: false, error: null };
  const error = state.key === key ? state.error : null;
  return { planes: state.planes.length === urls.length ? state.planes : urls.map(() => null), loading: !error, error };
}
