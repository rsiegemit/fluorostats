// Saving an on-screen chart as a file: the SVG with the page's styles written into
// it (so it looks the same outside the app), or a PNG drawn from that SVG.

import { cssVar } from "./color";
import { downloadBlob } from "./download";
import { buildPdf, parseColor, pdfBytes } from "./pdf";
import { svgMarks } from "./pdfMarks";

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

/** The most characters a file name made from a title keeps. */
const NAME_MAX = 120;

/** A file name from a chart's title, as people write it ("Structures per mm³"): only the characters no
    system allows in a name (/ \ : * ? " < > |, control characters) go, and a leading or trailing dot. */
export function chartFileName(title: string): string {
  const stem = title
    // eslint-disable-next-line no-control-regex
    .replace(/[/\\:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .slice(0, NAME_MAX)
    .trim();
  return stem || "Chart";
}

/** The first opaque background colour behind `el` (the chart's card), for the saved file's backdrop. */
function backdrop(el: Element): string {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const bg = getComputedStyle(node).backgroundColor;
    if (bg && bg !== "transparent" && !/rgba\(.*,\s*0\)$/.test(bg)) return bg;
  }
  return cssVar("--fig-paper");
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

/** A drawing ready to save: its standalone markup and its size in CSS pixels. */
export interface ChartSource {
  markup: string;
  width: number;
  height: number;
}

const sizeOf = (svg: SVGSVGElement) => ({ width: Number(svg.getAttribute("width")) || svg.clientWidth, height: Number(svg.getAttribute("height")) || svg.clientHeight });
const asSource = (src: SVGSVGElement | ChartSource): ChartSource => ("markup" in src ? src : { markup: svgMarkup(src), ...sizeOf(src) });
const escapeXml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Space above each small multiple for its name. */
const LABEL_H = 24;

/**
 * Small multiples as one drawing, laid out as on screen: each panel's chart at its
 * place, its name (the condition, its n) above it, on the first panel's background.
 */
export function composeSvg(parts: { svg: SVGSVGElement; label: string }[]): ChartSource {
  const boxes = parts.map((p) => p.svg.getBoundingClientRect());
  const left = Math.min(...boxes.map((b) => b.left));
  const top = Math.min(...boxes.map((b) => b.top));
  // the gap between rows on screen holds each lower panel's name; the first row's goes in a band on top
  const cells = parts.map((p, i) => ({ ...p, x: Math.round(boxes[i]!.left - left), y: Math.round(boxes[i]!.top - top) + LABEL_H, ...sizeOf(p.svg) }));
  const width = Math.max(...cells.map((c) => c.x + c.width));
  const height = Math.max(...cells.map((c) => c.y + c.height));
  const css = parts[0] ? getComputedStyle(parts[0].svg) : null;
  const font = `font-family:${css?.getPropertyValue("font-family") ?? "sans-serif"};font-size:${cssVar("--text-md")};fill:${css?.getPropertyValue("color") || cssVar("--fig-ink")}`;
  const body = cells
    .map((c) => {
      const inner = svgMarkup(c.svg).replace(/^<\?xml[^>]*>\n/, "").replace(/^<svg /, `<svg x="${c.x}" y="${c.y}" `);
      return `<text x="${c.x + 8}" y="${c.y - 8}" style="${font}">${escapeXml(c.label)}</text>${inner}`;
    })
    .join("");
  const bg = parts[0] ? backdrop(parts[0].svg) : cssVar("--fig-paper");
  const markup = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="${SVG_NS}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${bg}"/>${body}</svg>`;
  return { markup, width, height };
}

/** Save the chart (or a composed set) as an SVG file. */
export function saveSvg(src: SVGSVGElement | ChartSource, title: string): Promise<void> {
  return downloadBlob(new Blob([asSource(src).markup], { type: "image/svg+xml" }), `${chartFileName(title)}.svg`);
}

/** Save a drawn figure as a vector PDF, `ptScale` points to its px (a page of its printed size), its text in Helvetica. */
export function savePdf(svg: SVGSVGElement, title: string, ptScale: number): Promise<void> {
  const page = { ...sizeOf(svg), scale: ptScale, background: parseColor(backdrop(svg)) };
  return downloadBlob(new Blob([pdfBytes(buildPdf(svgMarks(svg), page))], { type: "application/pdf" }), `${chartFileName(title)}.pdf`);
}

/** Download the chart (or a composed set) as a PNG at `scale` times its on-screen size (sharp when printed or zoomed). */
export async function savePng(src: SVGSVGElement | ChartSource, title: string, scale = 2): Promise<void> {
  const { markup, width, height } = asSource(src);
  const image = new Image();
  const loaded = new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("the chart could not be drawn as an image"));
  });
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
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
  await downloadBlob(blob, `${chartFileName(title)}.png`);
}
