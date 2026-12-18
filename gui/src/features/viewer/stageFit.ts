import { fittedBox } from "./layout";

/** The depth column's gap from the image and its width, where the style names none (`--depth-col-w`, narrower under 1000 px). */
const DEPTH_GAP = 20;
const DEPTH_COL = 140;
/** The strip it narrows to (`--depth-strip-w`, `--depth-strip-gap`), and how much larger the image must come for the strip to be worth
    its words: a tenth. The room is what the line under the image leaves (it is there in either layout), which the Live/Dead toolbar's
    legend row cuts to 252 px at 200 % zoom: 252 against the column's 218 is a gain of 1.16, and the image was back to 218 at 1.2. */
const STRIP_COL = 40;
const STRIP_GAP = 8;
const STRIP_GAIN = 1.1;

/** A custom property's number of px, from the row's style (declared in tokens.css as plain px so it reads back as written). */
const px = (style: CSSStyleDeclaration | null, name: string, fallback: number) => {
  const v = parseFloat(style?.getPropertyValue(name) ?? "");
  // 0 is a width, only a missing or unreadable one falls back (r3 L4)
  return Number.isFinite(v) ? v : fallback;
};

/** How the row lays out its image and depth column: stacked at 300 % and 400 % zoom, else side by side with the column this wide,
    gap included, or the strip this wide (`stripRoom`). */
export function rowShape(row: HTMLElement | null) {
  const style = row ? getComputedStyle(row) : null;
  return {
    stacked: style?.flexDirection === "column",
    depthRoom: px(style, "--depth-col-w", DEPTH_COL) + DEPTH_GAP,
    stripRoom: px(style, "--depth-strip-w", STRIP_COL) + px(style, "--depth-strip-gap", STRIP_GAP),
  };
}

/**
 * The image's box in the row's `room`, and the depth column's height when it does not simply match the image: at 300 % and
 * 400 % zoom the row stacks (Viewer.module.css), and the column goes under the image, the two sharing the height, rather than
 * beside it. Beside it, the column is a strip (`compact`: no labels, its words over the image) when that makes an image
 * much larger: a stack square or wide in a narrow stage, where the column's words left the image a sliver.
 */
export function stageBox(layout: Parameters<typeof fittedBox>[0], room: { width: number; height: number }, depth: boolean, { stacked, depthRoom, stripRoom }: ReturnType<typeof rowShape>) {
  if (stacked && depth) {
    const height = Math.max(0, (room.height - DEPTH_GAP) / 2);
    return { box: fittedBox(layout, room.width, height), depthHeight: height, compact: false };
  }
  const full = fittedBox(layout, room.width - (depth ? depthRoom : 0), room.height);
  const strip = fittedBox(layout, room.width - stripRoom, room.height);
  const compact = depth && strip.width >= full.width * STRIP_GAIN;
  return { box: compact ? strip : full, depthHeight: null, compact };
}
