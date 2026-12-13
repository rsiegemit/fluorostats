// A stack's small picture in the colours the stage shows it in. The server sends every channel's
// plane side by side in grey (one z, block-averaged) and names the channels in a header; each is
// painted in the colour Explore gives it by default (DAPI blue, GFP green…, any other channel the
// colour of its place, one channel grey), brightened to its own highlights, and the colours added.

import { defaultChannels } from "@/app/store";
import { channelRgb } from "./color";

/** The header naming the channels of an all-channel thumbnail, in order (percent-encoded JSON). */
export const CHANNELS_HEADER = "X-Channels";

/** The share of a channel's pixels at or below its brightest drawn level: the rest saturate, so a sparse stain still shows. */
const HIGHLIGHT = 0.995;
/** The lowest grey level drawn at full brightness: an empty channel's noise is never stretched to white. */
const MIN_HIGH = 64;

/** The channels named by an all-channel thumbnail's header; null when it names none it can read. */
export function channelNames(header: string | null): string[] | null {
  if (!header) return null;
  try {
    const value: unknown = JSON.parse(decodeURIComponent(header));
    return Array.isArray(value) && value.every((v) => typeof v === "string") && value.length > 0 ? (value as string[]) : null;
  } catch {
    return null;
  }
}

/** The grey level at the `share` quantile of `levels` (0–255 counts). */
function quantile(counts: number[], total: number, share: number): number {
  let seen = 0;
  for (let v = 0; v < counts.length; v++) {
    seen += counts[v]!;
    if (seen >= share * total) return v;
  }
  return counts.length - 1;
}

/**
 * The RGBA pixels of one tile from `grey` (RGBA, `width` × `height`, the channels' tiles side by
 * side): channel i's tile painted in `colours[i]` (0–1 RGB), each stretched so its highlights reach
 * full brightness, and the channels added, clipped at white.
 */
export function composite(grey: Uint8ClampedArray, width: number, height: number, colours: readonly (readonly [number, number, number])[]): Uint8ClampedArray {
  const n = colours.length;
  const tile = Math.floor(width / n);
  const out = new Uint8ClampedArray(tile * height * 4);
  colours.forEach((rgb, c) => {
    const counts = new Array<number>(256).fill(0);
    for (let y = 0; y < height; y++) for (let x = 0; x < tile; x++) counts[grey[(y * width + c * tile + x) * 4]!]! += 1;
    const gain = 255 / Math.max(MIN_HIGH, quantile(counts, tile * height, HIGHLIGHT));
    for (let y = 0; y < height; y++)
      for (let x = 0; x < tile; x++) {
        const v = grey[(y * width + c * tile + x) * 4]! * gain;
        const o = (y * tile + x) * 4;
        out[o] = out[o]! + v * rgb[0];
        out[o + 1] = out[o + 1]! + v * rgb[1];
        out[o + 2] = out[o + 2]! + v * rgb[2];
      }
  });
  for (let o = 3; o < out.length; o += 4) out[o] = 255;
  return out;
}

/** The colours the stage paints `names` in by default, as 0–1 RGB. */
export const stageColours = (names: readonly string[]) => defaultChannels(names.length, names).map((c) => channelRgb(c.color));

/**
 * The picture of an all-channel thumbnail `blob` whose channels are `names`: painted, then
 * centre-cropped to a `size` px square JPEG data URL; null when the browser cannot draw it.
 */
export async function paintThumb(blob: Blob, names: readonly string[], size: number): Promise<string | null> {
  if (typeof createImageBitmap === "undefined") return null;
  const bitmap = await createImageBitmap(blob);
  const read = document.createElement("canvas");
  read.width = bitmap.width;
  read.height = bitmap.height;
  const rctx = read.getContext("2d");
  if (!rctx || !bitmap.width || !bitmap.height) return null;
  rctx.drawImage(bitmap, 0, 0);
  const width = Math.floor(bitmap.width / names.length);
  const pixels = composite(rctx.getImageData(0, 0, bitmap.width, bitmap.height).data, bitmap.width, bitmap.height, stageColours(names));
  const painted = document.createElement("canvas");
  painted.width = width;
  painted.height = bitmap.height;
  painted.getContext("2d")?.putImageData(new ImageData(pixels, width, bitmap.height), 0, 0);
  const out = document.createElement("canvas");
  out.width = size;
  out.height = size;
  const side = Math.min(width, bitmap.height);
  out.getContext("2d")?.drawImage(painted, (width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  return out.toDataURL("image/jpeg", JPEG_QUALITY);
}

/** A thumbnail's JPEG quality: small to keep, sharp enough for a 96 px tile. */
export const JPEG_QUALITY = 0.8;

let unload: AbortController | null = null;

/** Aborted when the page is left (a reload, a new address): the pictures still on their way are dropped as aborted, which
    their callers catch, never left to the browser to fail as it unloads (WebKit's "access control checks" errors). WebKit
    cancels a leaving page's requests before "pagehide", so "beforeunload" aborts them; and a page being left asks for no
    more (a queue would start the next picture as the last is dropped) until it is shown again from the back-forward
    cache (r14 walk-2 L-f). The app asks nothing on leaving, so "beforeunload" is always followed by the page going. */
function leaving(): AbortController {
  if (unload) return unload;
  const controller = new AbortController();
  unload = controller;
  if (typeof window !== "undefined") {
    for (const event of ["beforeunload", "pagehide"]) window.addEventListener(event, () => controller.abort(), { once: true });
    window.addEventListener("pageshow", (e) => e.persisted && unload === controller && (unload = null), { once: true });
  }
  return controller;
}

/** Fetch `url` (an all-channel thumbnail) and paint it; null when the stack has no picture (the server's 204), with the server's reason header. */
export async function fetchPicture(url: string, size: number): Promise<{ src: string | null; status: number; headers: Headers }> {
  const res = await fetch(url, { credentials: "same-origin", signal: leaving().signal });
  if (res.status !== 200) return { src: null, status: res.status, headers: res.headers };
  const names = channelNames(res.headers.get(CHANNELS_HEADER)) ?? ["Channel 1"];
  return { src: await paintThumb(await res.blob(), names, size), status: res.status, headers: res.headers };
}
