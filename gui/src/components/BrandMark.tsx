import clsx from "clsx";
import { APP_NAME } from "@/lib/appName";
import s from "./BrandMark.module.css";

/** The FluoroStats mark at a small size: the logo's three bars and its largest droplets, drawn
    on the pixel grid of each size (the full droplet field turns to mush below 48 px). The same
    geometry as public/brand/mark-<size>.svg; its colours are the logo's own (--brand-*). */
type Drop = readonly [cx: number, cy: number, rx: number, ry: number, fill: string, opacity: number];
type Bar = readonly [x: number, top: number, width: number];
interface Geometry {
  base: number;
  radius: number;
  bars: readonly [Bar, Bar, Bar];
  drops: readonly Drop[];
}

const DROP = "var(--brand-drop)";
const GLOW = "var(--brand-glow)";
const DEEP = "var(--brand-drop-deep)";
const BAR_FILLS = ["var(--brand-blue)", "var(--brand-green)", "var(--brand-red)"] as const;

export const MARK_SIZES = [16, 20, 24, 32] as const;
export type MarkSize = (typeof MARK_SIZES)[number];

const GEOMETRY: Record<MarkSize, Geometry> = {
  16: {
    base: 15,
    radius: 0.75,
    bars: [[5, 8, 3], [9, 1, 3], [13, 11, 3]],
    drops: [[2.6, 11.6, 2.6, 2.2, DROP, 0.95], [4, 4.6, 2.1, 1.8, GLOW, 0.8]],
  },
  20: {
    base: 19,
    radius: 1,
    bars: [[6, 10, 4], [11, 1, 4], [16, 15, 4]],
    drops: [[3.2, 14.6, 3.2, 2.7, DROP, 0.95], [5.6, 5.6, 2.6, 2.2, GLOW, 0.8], [1.6, 8.8, 1.4, 1.2, DEEP, 0.9]],
  },
  24: {
    base: 23,
    radius: 1,
    bars: [[7, 11, 5], [13, 1, 5], [19, 17, 5]],
    drops: [[3.8, 17.6, 3.8, 3.2, DROP, 0.95], [6.6, 6.6, 3.1, 2.6, GLOW, 0.8], [1.9, 11, 1.6, 1.4, DEEP, 0.9]],
  },
  32: {
    base: 31,
    radius: 1.5,
    bars: [[10, 15, 6], [18, 2, 6], [26, 23, 6]],
    drops: [[5.4, 22.5, 5.2, 4.3, DROP, 0.95], [9, 9.5, 4.2, 3.5, GLOW, 0.8], [2.6, 14.4, 2.2, 1.8, DEEP, 0.9]],
  },
};

/** The mark, named "FluoroStats" for assistive technology. */
export function BrandMark({ size = MARK_SIZES[1], className }: { size?: MarkSize; className?: string }) {
  const g = GEOMETRY[size];
  return (
    <svg className={clsx(s.mark, className)} width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={APP_NAME}>
      {g.drops.map(([cx, cy, rx, ry, fill, opacity]) => (
        <ellipse key={`${cx},${cy}`} cx={cx} cy={cy} rx={rx} ry={ry} fill={fill} fillOpacity={opacity} />
      ))}
      {g.bars.map(([x, top, width], i) => (
        <rect key={x} x={x} y={top} width={width} height={g.base - top} rx={g.radius} fill={BAR_FILLS[i]} />
      ))}
    </svg>
  );
}

/** The full lock-up (droplets, network, bars and wordmark) as the designed logo, for the screens
    that introduce FluoroStats rather than work in it. Sized by the caller's width. */
export function BrandLockup({ className }: { className?: string }) {
  return <img className={clsx(s.lockup, className)} src={`${import.meta.env.BASE_URL}brand/logo-on-dark.svg`} alt={APP_NAME} draggable={false} />;
}
