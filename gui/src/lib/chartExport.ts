// Saving an on-screen chart as a file: the SVG with the page's styles written into
// it (so it looks the same outside the app), or a PNG drawn from that SVG.

import { downloadBlob } from "./download";

/** The style properties a chart's marks and text use; copied from the page onto each element. */
const PROPS = [
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-opacity",
  "opacity",
  "paint-order",
  "font-family",
  "font-size",
  "font-weight",
  "font-variant-numeric",
  "text-anchor",
  "dominant-baseline",
  "visibility",
] as const;

const SVG_NS = "http://www.w3.org/2000/svg";

/** "Object diameter (µm)" → "object-diameter-um": a file name from a chart's title. */
export function chartFileName(title: string): string {
  const stem = title
    .replace(/[µμ]/g, "u")
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "-");
  return stem || "chart";
}

/** The first opaque background colour behind `el` (the chart's card), for the saved file's backdrop. */
function backdrop(el: Element): string {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const bg = getComputedStyle(node).backgroundColor;
    if (bg && bg !== "transparent" && !/rgba\(.*,\s*0\)$/.test(bg)) return bg;
  }
  return "#ffffff";
}

/**
 * A standalone copy of a chart's SVG: every element's computed style written inline
 * (the stylesheet's classes and colour variables do not travel with the file), invisible
 * hover targets dropped, and a background the size of the chart.
 */
export function svgMarkup(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const source = [svg, ...svg.querySelectorAll("*")];
  const target = [clone, ...clone.querySelectorAll("*")];
  source.forEach((el, i) => {
    const out = target[i] as SVGElement;
    const css = getComputedStyle(el);
    out.setAttribute("style", PROPS.map((p) => `${p}:${css.getPropertyValue(p)}`).filter((d) => !d.endsWith(":")).join(";"));
    out.removeAttribute("class");
  });
  clone.querySelectorAll("[data-export='skip']").forEach((el) => el.remove());
  clone.setAttribute("xmlns", SVG_NS);
  const width = svg.getAttribute("width") ?? String(svg.clientWidth);
  const height = svg.getAttribute("height") ?? String(svg.clientHeight);
  const bg = document.createElementNS(SVG_NS, "rect");
  bg.setAttribute("width", width);
  bg.setAttribute("height", height);
  bg.setAttribute("fill", backdrop(svg));
  clone.insertBefore(bg, clone.firstChild);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
}

/** Download the chart as an SVG file. */
export function saveSvg(svg: SVGSVGElement, title: string): void {
  downloadBlob(new Blob([svgMarkup(svg)], { type: "image/svg+xml" }), `${chartFileName(title)}.svg`);
}

/** Download the chart as a PNG at `scale` times its on-screen size (sharp when printed or zoomed). */
export async function savePng(svg: SVGSVGElement, title: string, scale = 2): Promise<void> {
  const width = Number(svg.getAttribute("width")) || svg.clientWidth;
  const height = Number(svg.getAttribute("height")) || svg.clientHeight;
  const image = new Image();
  const loaded = new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("the chart could not be drawn as an image"));
  });
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup(svg))}`;
  await loaded;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("this browser cannot draw the chart as an image");
  ctx.scale(scale, scale);
  ctx.drawImage(image, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("the image could not be made");
  downloadBlob(blob, `${chartFileName(title)}.png`);
}
