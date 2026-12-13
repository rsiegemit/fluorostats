import type { ReactNode } from "react";
import type { Variant } from "@/api/types";
import { Segmented } from "@/components";
import { ICON_LG } from "@/components/icon";
import s from "./Commands.module.css";

// A 16 px glyph of each figure kind, drawn in the text's own ink (one colour, as a toolbar's icons are), so the kinds
// read at a glance without a card each. Each is path data on the icon's 16-unit grid, as an icon set's are: its
// outlines (`line`, in the text's stroke), a dashed reference line (`dashed`) and its solid marks (`solid`).
type Glyph = { line?: string; dashed?: string; solid?: string };
const GLYPHS: Record<string, Glyph> = {
  strip: {
    solid:
      "M1.8 10a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0ZM3.3 12a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0ZM6.8 6a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0ZM8.3 8a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0ZM6.8 4.5a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0ZM11.8 9a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0ZM10.8 11a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0Z",
  },
  box: { line: "M2.5 6.5h4v5h-4Z M4.5 3V6.5 M4.5 11.5V14 M9.5 4.5h4v5h-4Z M11.5 2V4.5 M11.5 9.5V12" },
  heatmap: { line: "M2.5 2.5h11v11h-11Z M6.2 2.5V13.5 M9.8 2.5V13.5 M2.5 6.2H13.5 M2.5 9.8H13.5", solid: "M6.2 6.2h3.6v3.6h-3.6Z" },
  forest: { dashed: "M8 1.5V14.5", line: "M3 4H11 M6 8H14 M2 12H9", solid: "M5.7 2.7h2.6v2.6h-2.6ZM8.7 6.7h2.6v2.6h-2.6ZM4.2 10.7h2.6v2.6h-2.6Z" },
  lollipop: {
    line: "M2 2V14 M2 4H11 M2 8H7 M2 12H13",
    solid: "M9.4 4a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0ZM5.4 8a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0ZM11.4 12a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0Z",
  },
  modality: { line: "M2 2.5h3.5v4.5h-3.5Z M6.5 2.5h3.5v4.5h-3.5Z M11 2.5h3.5v4.5h-3.5Z M2 9h3.5v4.5h-3.5Z M6.5 9h3.5v4.5h-3.5Z M11 9h3.5v4.5h-3.5Z" },
};

/** The dash of a glyph's reference line: a stroke's width on, as much off. */
const DASH = `${ICON_LG.strokeWidth} ${ICON_LG.strokeWidth}`;

/** A glyph's paths: outlines, the dashed line, then the solid marks over them. */
const GlyphPaths = ({ glyph }: { glyph: Glyph }): ReactNode => (
  <>
    {glyph.line && <path d={glyph.line} />}
    {glyph.dashed && <path d={glyph.dashed} strokeDasharray={DASH} />}
    {glyph.solid && <path d={glyph.solid} fill="currentColor" stroke="none" />}
  </>
);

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
          <GlyphPaths glyph={glyph} />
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
