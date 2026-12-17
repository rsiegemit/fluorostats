// "Save view as PNG": the current plane at full resolution with its true aspect,
// the analysis overlay when shown, and a burnt-in scale bar.

import type { Pane } from "./layout";
import { downloadBlob } from "@/lib/download";
import { imageNotMade, pngNotEncoded } from "@/lib/hostCopy";
import { niceScaleBar } from "./maths";
import { cssVar } from "@/lib/color";

/**
 * The burnt-in scale bar, in proportion to the saved image's width `w` (px) so it reads the
 * same at any resolution: at most this share of the width long, set in from the corner,
 * its thickness and label size, each with a floor for a small image.
 */
const BAR = {
  maxShare: 0.22,
  margin: { share: 0.03, min: 8 },
  thick: { per: 160, min: 2 },
  font: { per: 42, min: 10 },
  /** The label's gap above the bar, as a share of its size. */
  gap: 0.3,
} as const;

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(pngNotEncoded()))), "image/png"),
  );
}

/** Compose pane 0 of the viewer under `root` into a PNG and download it as `filename`. */
export async function savePanePng(root: HTMLElement, pane: Pane, filename: string): Promise<void> {
  const src = root.querySelector<HTMLCanvasElement>('canvas[data-pane="0"]');
  if (!src) throw new Error("Nothing is shown yet. Wait for the slice to load, then save again.");
  const w = pane.geo.cols;
  const h = Math.max(1, Math.round(pane.geo.rows * pane.geo.rowAspect));
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ctx = out.getContext("2d");
  if (!ctx) throw new Error(imageNotMade());
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, w, h);

  const ov = root.querySelector<HTMLImageElement>('img[data-overlay-pane="0"]');
  if (ov && ov.complete && ov.naturalWidth > 0) ctx.drawImage(ov, 0, 0, w, h);

  const bar = niceScaleBar(pane.geo.umPerCol, w * BAR.maxShare);
  const margin = Math.round(Math.max(BAR.margin.min, w * BAR.margin.share));
  const thick = Math.max(BAR.thick.min, Math.round(w / BAR.thick.per));
  const font = Math.max(BAR.font.min, Math.round(w / BAR.font.per));
  const x = margin;
  const y = h - margin - thick;
  ctx.fillStyle = cssVar("--on-image");
  ctx.shadowColor = cssVar("--image-scrim");
  ctx.shadowBlur = Math.max(BAR.thick.min, thick);
  ctx.fillRect(x, y, Math.round(bar.px), thick);
  ctx.font = `${cssVar("--weight-strong")} ${font}px ${cssVar("--font")}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillText(bar.label, x + bar.px / 2, y - Math.round(font * BAR.gap));

  await downloadBlob(await toBlob(out), filename);
}
