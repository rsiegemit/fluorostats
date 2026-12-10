import type { ReactNode } from "react";
import type { Variant } from "@/api/types";
import { Segmented } from "@/components";
import { ICON_LG } from "@/components/icon";
import s from "./Commands.module.css";

// A 16 px glyph of each figure kind, drawn in the text's own ink (one colour, as a
// toolbar's icons are), so the kinds read at a glance without a card each.
const GLYPHS: Record<string, ReactNode> = {
  strip: (
    <g fill="currentColor" stroke="none">
      {[
        [3, 10],
        [4.5, 12],
        [8, 6],
        [9.5, 8],
        [8, 4.5],
        [13, 9],
        [12, 11],
      ].map(([cx, cy]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={1.2} />
      ))}
    </g>
  ),
  box: (
    <g>
      <rect x={2.5} y={6.5} width={4} height={5} />
      <line x1={4.5} x2={4.5} y1={3} y2={6.5} />
      <line x1={4.5} x2={4.5} y1={11.5} y2={14} />
      <rect x={9.5} y={4.5} width={4} height={5} />
      <line x1={11.5} x2={11.5} y1={2} y2={4.5} />
      <line x1={11.5} x2={11.5} y1={9.5} y2={12} />
    </g>
  ),
  heatmap: (
    <g>
      <rect x={2.5} y={2.5} width={11} height={11} />
      <line x1={6.2} x2={6.2} y1={2.5} y2={13.5} />
      <line x1={9.8} x2={9.8} y1={2.5} y2={13.5} />
      <line x1={2.5} x2={13.5} y1={6.2} y2={6.2} />
      <line x1={2.5} x2={13.5} y1={9.8} y2={9.8} />
      <rect x={6.2} y={6.2} width={3.6} height={3.6} fill="currentColor" />
    </g>
  ),
  forest: (
    <g>
      <line x1={8} x2={8} y1={1.5} y2={14.5} strokeDasharray="1.5 1.5" />
      {[
        [3, 11, 4],
        [6, 14, 8],
        [2, 9, 12],
      ].map(([x1, x2, y]) => (
        <g key={y}>
          <line x1={x1} x2={x2} y1={y} y2={y} />
          <rect x={(x1! + x2!) / 2 - 1.3} y={y! - 1.3} width={2.6} height={2.6} fill="currentColor" stroke="none" />
        </g>
      ))}
    </g>
  ),
  lollipop: (
    <g>
      <line x1={2} x2={2} y1={2} y2={14} />
      {[
        [11, 4],
        [7, 8],
        [13, 12],
      ].map(([x, y]) => (
        <g key={y}>
          <line x1={2} x2={x} y1={y} y2={y} />
          <circle cx={x} cy={y} r={1.6} fill="currentColor" stroke="none" />
        </g>
      ))}
    </g>
  ),
  modality: (
    <g>
      {[2.5, 9].flatMap((y) => [2, 6.5, 11].map((x) => <rect key={`${x}-${y}`} x={x} y={y} width={3.5} height={4.5} />))}
    </g>
  ),
};

/** A kind's name as the control shows it: short, the full name in its tooltip. */
const SHORT: Record<string, string> = {
  strip: "Dots",
  box: "Box",
  heatmap: "Heatmap",
  forest: "Forest",
  lollipop: "Lollipop",
  modality: "By staining",
};

/** A kind's glyph (none for a kind the GUI has no glyph for) and its short name. */
export function KindLabel({ id, label }: { id: string; label: string }) {
  const glyph = GLYPHS[id];
  return (
    <span className={s.kind}>
      {glyph && (
        <svg viewBox={`0 0 ${ICON_LG.size} ${ICON_LG.size}`} width={ICON_LG.size} height={ICON_LG.size} strokeWidth={ICON_LG.strokeWidth} aria-hidden="true" className={s.glyph}>
          {glyph}
        </svg>
      )}
      {SHORT[id] ?? label}
    </span>
  );
}

/** The kinds as one segmented control, each a monochrome glyph and a short name, its full name and help on hover. */
export function VariantPicker({ variants, value, onChange, label = "Kind of figure" }: { variants: Variant[]; value: string; onChange: (id: string) => void; label?: string }) {
  return (
    <div className={s.variants}>
      <Segmented
        label={label}
        value={value}
        onChange={onChange}
        options={variants.map((v) => ({ value: v.id, label: <KindLabel id={v.id} label={v.label} />, title: v.help ? `${v.label}: ${v.help}` : v.label }))}
      />
    </div>
  );
}
