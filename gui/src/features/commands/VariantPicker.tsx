import clsx from "clsx";
import type { ReactNode } from "react";
import type { Variant } from "@/api/types";
import { seriesVar } from "@/lib/color";
import s from "./Commands.module.css";

// A sketch of each figure kind, so the kinds read at a glance. Drawn in the
// condition colours; a kind the GUI has no sketch for shows its name only.
const dot = (cx: number, cy: number, i: number) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={2.4} fill={seriesVar(i)} />;
const SKETCHES: Record<string, ReactNode> = {
  strip: [12, 30, 48].flatMap((x, i) => [22, 28, 18, 32].map((y, k) => dot(x + (k % 2 ? 3 : -3), y - i * 6, i))),
  box: [14, 32, 50].map((x, i) => (
    <g key={x} stroke={seriesVar(i)} fill="none" strokeWidth={1.5}>
      <rect x={x - 6} y={14 - i * 3} width={12} height={16} />
      <line x1={x - 6} x2={x + 6} y1={22 - i * 3} y2={22 - i * 3} />
      <line x1={x} x2={x} y1={6 - i * 3} y2={14 - i * 3} />
      <line x1={x} x2={x} y1={30 - i * 3} y2={36 - i * 2} />
    </g>
  )),
  heatmap: [0, 1, 2].flatMap((r) =>
    [0, 1, 2, 3].map((c) => <rect key={`${r}${c}`} x={6 + c * 13} y={4 + r * 12} width={12} height={11} fill={seriesVar((r + c) % 2 ? 1 : 0)} opacity={0.35 + 0.2 * ((r * 3 + c) % 4)} />),
  ),
  forest: [10, 20, 30].map((y, i) => (
    <g key={y} stroke={seriesVar(i)} strokeWidth={1.5}>
      <line x1={14 + i * 6} x2={42 + i * 4} y1={y} y2={y} />
      <rect x={26 + i * 5} y={y - 3} width={6} height={6} fill={seriesVar(i)} />
    </g>
  )),
  lollipop: [10, 20, 30].map((y, i) => (
    <g key={y} stroke={seriesVar(i)} strokeWidth={1.5}>
      <line x1={6} x2={22 + i * 12} y1={y} y2={y} />
      <circle cx={22 + i * 12} cy={y} r={3} fill={seriesVar(i)} />
    </g>
  )),
  modality: [0, 1].flatMap((r) => [0, 1, 2].map((c) => <rect key={`${r}${c}`} x={6 + c * 17} y={4 + r * 17} width={15} height={15} fill="none" stroke={seriesVar(c)} strokeWidth={1.5} />)),
};

/** The figure kinds as cards with a sketch each. */
export function VariantPicker({ variants, value, onChange }: { variants: Variant[]; value: string; onChange: (id: string) => void }) {
  return (
    <div className={s.variants} role="radiogroup" aria-label="Kind of figure">
      {variants.map((v) => (
        <button
          key={v.id}
          type="button"
          role="radio"
          aria-checked={v.id === value}
          className={clsx(s.variant, v.id === value && s.variantOn)}
          title={v.help}
          onClick={() => onChange(v.id)}
        >
          <svg viewBox="0 0 60 40" width={60} height={40} aria-hidden="true" className={s.sketch}>
            {SKETCHES[v.id]}
          </svg>
          <span className={s.variantName}>{v.label}</span>
        </button>
      ))}
    </div>
  );
}
