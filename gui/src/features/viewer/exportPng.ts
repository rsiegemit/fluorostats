// "Save view as PNG": the current plane at full resolution with its true aspect,
// the analysis overlay when shown, and a burnt-in scale bar.

import type { Pane } from "./layout";
import { niceScaleBar } from "./maths";

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The browser could not encode the PNG."))), "image/png"),
  );
}

/** Compose pane 0 of the viewer under `root` into a PNG and download it as `filename`. */
export async function savePanePng(root: HTMLElement, pane: Pane, filename: string): Promise<void> {
  const src = root.querySelector<HTMLCanvasElement>('canvas[data-pane="0"]');
  if (!src) throw new Error("Nothing is shown yet. Wait for the plane to load, then save again.");
  const w = pane.geo.cols;
  const h = Math.max(1, Math.round(pane.geo.rows * pane.geo.rowAspect));
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ctx = out.getContext("2d");
  if (!ctx) throw new Error("The browser could not create an image to save.");
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, w, h);

  const ov = root.querySelector<HTMLImageElement>('img[data-overlay-pane="0"]');
  if (ov && ov.complete && ov.naturalWidth > 0) ctx.drawImage(ov, 0, 0, w, h);

  const bar = niceScaleBar(pane.geo.umPerCol, w * 0.22);
  const margin = Math.round(Math.max(8, w * 0.03));
  const thick = Math.max(2, Math.round(w / 160));
  const font = Math.max(10, Math.round(w / 42));
  const x = margin;
  const y = h - margin - thick;
  ctx.fillStyle = "#ffffff";
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = Math.max(2, thick);
  ctx.fillRect(x, y, Math.round(bar.px), thick);
  ctx.font = `600 ${font}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillText(bar.label, x + bar.px / 2, y - Math.round(font * 0.3));

  const blob = await toBlob(out);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
