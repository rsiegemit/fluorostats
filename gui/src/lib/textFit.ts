import { useLayoutEffect, useState, type RefObject } from "react";
import { middleTruncate } from "./distinctNames";

/**
 * The canvas font an element draws its text in, built from the longhands: WebKit (the desktop app's WKWebView)
 * returns "" for the computed `font` shorthand, which would leave a canvas at its 10 px default (r13 walk-3 H1).
 */
export function canvasFont(css: Pick<CSSStyleDeclaration, "fontStyle" | "fontWeight" | "fontSize" | "fontFamily">): string {
  return [css.fontStyle, css.fontWeight, css.fontSize, css.fontFamily].filter(Boolean).join(" ");
}

/** One canvas to measure text with, made on first use. */
let measurer: CanvasRenderingContext2D | null | undefined;
export function textMeasurer(): CanvasRenderingContext2D | null {
  measurer ??= document.createElement("canvas").getContext("2d");
  return measurer;
}

/** `label` cut in its middle (`middleTruncate`, its last `keepTail` characters kept) to the most characters that `fits`. */
export function fitMiddle(label: string, keepTail: number, fits: (text: string) => boolean): string {
  for (let max = label.length; max > keepTail + 1; max--) {
    const text = middleTruncate(label, max, keepTail);
    if (fits(text)) return text;
  }
  return `…${label.slice(label.length - keepTail).replace(/^[\s·]+/, "")}`;
}

/** `text` whole where it `fits`, else cut after the last whole word that fits with an ellipsis (the first word alone where not even
    it does, for the stylesheet's own ellipsis to cut). A cut at a word's end is the same for every row that shares the words. */
export function fitWords(text: string, fits: (text: string) => boolean): string {
  if (fits(text)) return text;
  const ends = [...text.matchAll(/\s+/g)].map((m) => m.index).reverse();
  for (const end of ends) {
    const cut = `${text.slice(0, end).replace(/[\s—–·,:;-]+$/u, "")}…`;
    if (fits(cut)) return cut;
  }
  return `${text.split(/\s/)[0]}…`;
}

const SLACK = 2;

/** How wide a box to give `text` so that its stylesheet's ellipsis cuts it after a whole word, where it does not fit `available`: the
    width of its cut (`fitWords`) and the `SLACK` the browser's own layout may need of it (a hair more than the measure says, never
    a space's width, so the next word does not creep in); null where it fits. */
export function wordFitWidth(text: string, available: number, measure: (text: string) => number): number | null {
  const cut = fitWords(text, (t) => measure(t) <= available);
  return cut === text ? null : measure(cut) + SLACK;
}
/**
 * The width to cap `text`'s box at, so that its ellipsis falls after a whole word in the room `box` has beside the widest of `beside`
 * (the texts that stay whole after it: those of every row that shares `text`, so each of them gets the same cap, and is cut at
 * the same word), in the box's own font (`wordFitWidth`); null before it is laid out, where nothing can be measured, or where it
 * fits. The text itself stays whole in the page, so what a screen reader reads is what is written.
 */
export function useWordFitWidth(box: RefObject<HTMLElement | null>, text: string, beside: readonly string[]): number | null {
  const [room, setRoom] = useState({ width: 0, font: "" });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setRoom({ width: el.clientWidth, font: canvasFont(getComputedStyle(el)) });
    read();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(read);
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [box]);
  const ctx = room.width > 0 && room.font ? textMeasurer() : null;
  if (!ctx) return null;
  ctx.font = room.font;
  const measure = (t: string) => ctx.measureText(t).width;
  return wordFitWidth(text, room.width - Math.max(0, ...beside.map(measure)), measure);
}

/**
 * `label` fitted by pixels to the text box of `ref` (its width less padding, in its own font), cut in its middle
 * with its last `keepTail` characters kept; `fallback` before it is laid out or where nothing can be measured.
 */
export function useFittedText(ref: RefObject<HTMLElement | null>, label: string, keepTail: number, fallback: string): string {
  const [width, setWidth] = useState(0);
  const [font, setFont] = useState("");
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const css = getComputedStyle(el);
      setWidth(el.clientWidth - parseFloat(css.paddingLeft || "0") - parseFloat(css.paddingRight || "0"));
      setFont(canvasFont(css));
    };
    read();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(read);
    observer?.observe(el);
    return () => observer?.disconnect();
  }, [ref]);
  const ctx = width > 0 && font ? textMeasurer() : null;
  if (!ctx) return fallback;
  ctx.font = font;
  return fitMiddle(label, keepTail, (text) => ctx.measureText(text).width <= width);
}
