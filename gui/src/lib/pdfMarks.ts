// What an on-screen SVG drawing draws, read from the page as marks a PDF can hold:
// each shape with the styles it is drawn in and its place in the drawing's own units
// (the preview's CSS scale undone), each run of text at the browser's own position.

import { circleOps, parseColor, pathOps, rectOps, type Mark, type Matrix, type PathOp } from "./pdf";

const CAPS = { butt: 0, round: 1, square: 2 } as const;
/** The weight from which text is drawn in Helvetica Bold. */
const BOLD_FROM = 600;

/** The matrix from `el`'s own units to `root`'s (both on screen, so the preview's zoom cancels out). */
function matrixIn(root: SVGSVGElement, el: SVGGraphicsElement): Matrix | null {
  const outer = root.getScreenCTM();
  const inner = el.getScreenCTM();
  if (!outer || !inner) return null;
  const m = outer.inverse().multiply(inner);
  return [m.a, m.b, m.c, m.d, m.e, m.f];
}

const num = (el: Element, name: string) => Number(el.getAttribute(name) ?? 0);

/** A shape's outline in its own units; null for an element that is not a shape. */
function shapeOps(el: Element): PathOp[] | null {
  switch (el.tagName.toLowerCase()) {
    case "line":
      return [
        ["M", num(el, "x1"), num(el, "y1")],
        ["L", num(el, "x2"), num(el, "y2")],
      ];
    case "rect":
      return rectOps(num(el, "x"), num(el, "y"), num(el, "width"), num(el, "height"));
    case "circle":
      return circleOps(num(el, "cx"), num(el, "cy"), num(el, "r"));
    case "path":
      return pathOps(el.getAttribute("d") ?? "");
    default:
      return null;
  }
}

/** The opacity an element is drawn at: its own times its ancestors' up to the drawing. */
function opacityOf(root: Element, el: Element): number {
  let o = 1;
  for (let node: Element | null = el; node && node !== root.parentElement; node = node.parentElement) o *= Number(getComputedStyle(node).opacity || 1);
  return o;
}

function shapeMark(root: SVGSVGElement, el: SVGGraphicsElement, ops: PathOp[]): Mark | null {
  const m = matrixIn(root, el);
  const css = getComputedStyle(el);
  const o = opacityOf(root, el);
  const fill = el.tagName.toLowerCase() === "line" ? null : parseColor(css.fill, o * Number(css.fillOpacity || 1));
  const width = parseFloat(css.strokeWidth) || 0;
  const stroke = width > 0 ? parseColor(css.stroke, o * Number(css.strokeOpacity || 1)) : null;
  if (!m || (!fill && !stroke)) return null;
  const dash = css.strokeDasharray === "none" ? [] : css.strokeDasharray.split(/[\s,]+/).map(parseFloat).filter((v) => Number.isFinite(v));
  return { kind: "path", m, ops, fill, stroke, width, dash, cap: CAPS[css.strokeLinecap as keyof typeof CAPS] ?? 0 };
}

/** One mark per text node of a text element, at the place the browser set its first character. */
function textMarks(root: SVGSVGElement, text: SVGTextElement): Mark[] {
  const m = matrixIn(root, text);
  if (!m) return [];
  const marks: Mark[] = [];
  let at = 0; // the characters before this node, in the text's own count
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.nodeValue ?? "";
      const parent = node.parentElement!;
      const css = getComputedStyle(parent);
      const fill = parseColor(css.fill, opacityOf(root, parent) * Number(css.fillOpacity || 1));
      if (value.trim() && fill && at < text.getNumberOfChars()) {
        const p = text.getStartPositionOfChar(at);
        marks.push({ kind: "text", m, x: p.x, y: p.y, text: value, size: parseFloat(css.fontSize), bold: Number(css.fontWeight) >= BOLD_FROM, fill });
      }
      at += value.length;
    } else if (node instanceof Element && visible(node)) node.childNodes.forEach(walk);
  };
  text.childNodes.forEach(walk);
  return marks;
}

const visible = (el: Element) => {
  const css = getComputedStyle(el);
  return el.getAttribute("data-export") !== "skip" && css.display !== "none" && css.visibility !== "hidden";
};

/** Every mark the drawing shows, in paint order. */
export function svgMarks(root: SVGSVGElement): Mark[] {
  const marks: Mark[] = [];
  const walk = (el: Element) => {
    if (!visible(el)) return;
    if (el instanceof SVGTextElement) {
      marks.push(...textMarks(root, el));
      return;
    }
    const ops = shapeOps(el);
    if (ops) {
      const mark = shapeMark(root, el as SVGGraphicsElement, ops);
      if (mark) marks.push(mark);
      return;
    }
    [...el.children].forEach(walk);
  };
  [...root.children].forEach(walk);
  return marks;
}
