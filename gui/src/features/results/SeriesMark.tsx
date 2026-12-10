import type { CSSProperties } from "react";
import { symbol, symbolDiamond, symbolSquare, symbolTriangle } from "d3-shape";
import { seriesShape, type Shape } from "@/lib/color";

const SYMBOLS = { square: symbolSquare, triangle: symbolTriangle, diamond: symbolDiamond } as const;

/** Each shape as a text glyph, for a condition's name: "●", "■", "▲", "◆". */
export const SHAPE_GLYPH: Record<Shape, string> = { circle: "●", square: "■", triangle: "▲", diamond: "◆" };

/** The glyph of series `series`'s shape. */
export const seriesGlyph = (series: number | undefined) => SHAPE_GLYPH[seriesShape(series ?? 0)];

interface MarkProps {
  /** The condition's series: past the twelve colours its shape tells it apart. */
  series: number | undefined;
  cx: number;
  cy: number;
  r: number;
  className?: string;
  style?: CSSProperties;
}

/** A sample's mark: a dot, or past the colours the series' shape, of the same area. */
export function SeriesMark({ series, cx, cy, r, className, style }: MarkProps) {
  const shape = seriesShape(series ?? 0);
  if (shape === "circle") return <circle className={className} cx={cx} cy={cy} r={r} style={style} />;
  const d = symbol(SYMBOLS[shape], Math.PI * r * r)() ?? "";
  return <path className={className} transform={`translate(${cx} ${cy})`} d={d} style={style} />;
}
