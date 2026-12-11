import { ChevronDown, Download, RotateCcw, SlidersHorizontal } from "lucide-react";
import { ICON, ICON_SM } from "@/components/icon";
import { Button, IconButton, Kbd, Segmented, Slider, Spinner, Tooltip } from "@/components";
import { SHORTCUTS } from "@/lib/shortcuts";
import { DepthRange } from "./DepthRange";
import type { ViewPreset } from "./geometry";
import { QUALITIES, QUALITY_LABEL, type Quality } from "./quality";
import type { RenderMode, SurfaceStyle } from "./renderer";
import type { FoundClass } from "@/features/viewer/overlayDisplay";
import s from "./Volume3D.module.css";

export interface Settings {
  mode: RenderMode;
  density: number;
  quality: Quality;
  depth: [number, number];
  surface: SurfaceStyle;
  surfaceOpacity: number;
  /** Depth drawn this many times its true length; the axes keep true µm. */
  zStretch: number;
}

/** How far the depth can be stretched: true proportions, or a deep stack over a small field drawn deeper. */
export const Z_STRETCHES = [1, 2, 5, 10] as const;

interface Props {
  open: boolean;
  onOpen: (open: boolean) => void;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  slices: number;
  sliceUm: number;
  /** Why the quality was lowered automatically, if it was. */
  qualityNote: string | null;
  /** What the analysis overlay is doing; absent when there is none. */
  found: { state: "loading" | "ready" | "empty" | "error"; message?: string } | null;
  /** The classes the surfaces are drawn in (live and dead apart); one class is just "Found". */
  foundClasses?: readonly FoundClass[];
  onView: (preset: ViewPreset | "reset") => void;
  onSave: () => void;
  saving: boolean;
  canSave: boolean;
  frameMs: number | null;
}

const MODES: { value: RenderMode; label: string; title: string }[] = [
  { value: "mip", label: "Max intensity", title: "Brightest point along each line of sight" },
  { value: "translucent", label: "Translucent", title: "See-through rendering that keeps depth order" },
];

type RowsProps = Pick<Props, "settings" | "onChange" | "slices" | "sliceUm" | "qualityNote">;

/** How the stack is drawn: render mode, density, quality, and the depth range shown. */
function RenderRows({ settings: st, onChange, slices, sliceUm, qualityNote }: RowsProps) {
  return (
    <>
      <div className={s.row}>
        <span className={s.rowLabel}>Render</span>
        <Segmented size="sm" label="Rendering" value={st.mode} onChange={(mode) => onChange({ mode })} options={MODES} />
      </div>
      {st.mode === "translucent" && (
        <div className={s.rowStack}>
          <span className={s.rowLabel}>Density</span>
          <Slider label="Density" value={st.density} min={0.05} max={1} step={0.05} onChange={(density) => onChange({ density })} ends={["airy", "solid"]} />
        </div>
      )}
      <div className={s.row}>
        <span className={s.rowLabel}>Quality</span>
        <Segmented
          size="sm"
          label="Quality"
          value={st.quality}
          onChange={(quality) => onChange({ quality })}
          options={QUALITIES.map((q) => ({ value: q, label: QUALITY_LABEL[q] }))}
        />
      </div>
      {qualityNote && <p className={s.note}>{qualityNote}</p>}
      <div className={s.row}>
        <span className={s.rowLabel}>Depth drawn</span>
        <Segmented
          size="sm"
          label="Depth drawn"
          value={String(st.zStretch)}
          onChange={(v) => onChange({ zStretch: Number(v) })}
          options={Z_STRETCHES.map((z) => ({ value: String(z), label: z === 1 ? "True" : `×${z}` }))}
        />
      </div>
      {st.zStretch !== 1 && <p className={s.note}>{`Depth drawn ${st.zStretch} times its length; the axes give true µm.`}</p>}
      <div className={s.rowStack}>
        <span className={s.rowLabel}>Depth shown</span>
        <DepthRange value={st.depth} onChange={(depth) => onChange({ depth })} slices={slices} stepUm={sliceUm} />
      </div>
    </>
  );
}

type FoundProps = Pick<Props, "settings" | "onChange" | "foundClasses"> & { found: NonNullable<Props["found"]> };

/** How the analysis's found structures are drawn, and what the overlay is doing. */
function FoundBlock({ settings: st, onChange, found, foundClasses = [] }: FoundProps) {
  const named = foundClasses.filter((c) => c.name);
  return (
    <div className={s.foundBlock}>
      <div className={s.row}>
        {named.length > 1 ? (
          <span className={s.rowLabel}>
            {named.map((c) => (
              <span key={c.token} className={s.foundKey}>
                <span className={s.foundSwatch} style={{ background: `var(${c.token})` }} aria-hidden="true" />
                {c.name}
              </span>
            ))}
          </span>
        ) : (
          <span className={s.rowLabel}>
            <span className={s.foundSwatch} aria-hidden="true" />
            Found
          </span>
        )}
        <Segmented
          size="sm"
          label="Found structures drawn as"
          value={st.surface}
          onChange={(surface) => onChange({ surface })}
          options={[
            { value: "surface", label: "Surface", title: "Solid, lit surfaces" },
            { value: "outline", label: "Outline", title: "Glowing outlines that let the stack show through" },
          ]}
        />
      </div>
      {found.state === "ready" && (
        <div className={s.rowStack}>
          <span className={s.rowLabel}>Opacity</span>
          <Slider label="Found opacity" value={st.surfaceOpacity} min={0} max={1} step={0.05} onChange={(surfaceOpacity) => onChange({ surfaceOpacity })} />
        </div>
      )}
      {found.state === "loading" && (
        <p className={s.note}>
          <Spinner size={ICON_SM.size} /> Building the surface…
        </p>
      )}
      {found.state === "empty" && <p className={s.note}>The analysis found nothing to draw with these settings.</p>}
      {found.state === "error" && <p className={s.noteError}>{found.message}</p>}
    </div>
  );
}

/** Preset camera views, and saving the picture. */
function PanelFoot({ onView, onSave, saving, canSave }: Pick<Props, "onView" | "onSave" | "saving" | "canSave">) {
  return (
    <footer className={s.panelFoot}>
      <div className={s.views} role="group" aria-label="Preset views">
        <Tooltip content={SHORTCUTS.view3dTop.label} shortcut="view3dTop">
          <Button size="sm" variant="quiet" onClick={() => onView("top")}>
            Top
          </Button>
        </Tooltip>
        <Tooltip content={SHORTCUTS.view3dSide.label} shortcut="view3dSide">
          <Button size="sm" variant="quiet" onClick={() => onView("side")}>
            Side
          </Button>
        </Tooltip>
        <Tooltip content={SHORTCUTS.view3dOblique.label} shortcut="view3dOblique">
          <Button size="sm" variant="quiet" onClick={() => onView("oblique")}>
            Oblique
          </Button>
        </Tooltip>
        <IconButton size="sm" label={SHORTCUTS.view3dReset.label} shortcut="view3dReset" icon={<RotateCcw {...ICON} />} onClick={() => onView("reset")} />
      </div>
      <Button size="sm" icon={<Download {...ICON} />} onClick={onSave} loading={saving} disabled={!canSave}>
        Save PNG
      </Button>
    </footer>
  );
}

/** The 3D view's own settings, docked in the canvas's bottom-right corner. */
export function ControlsPanel(p: Props) {
  if (!p.open) {
    return (
      <button type="button" className={s.panelPill} onClick={() => p.onOpen(true)} aria-expanded={false}>
        <SlidersHorizontal {...ICON} aria-hidden="true" />
        <span>View settings</span>
      </button>
    );
  }
  return (
    <section className={s.panel} aria-label="3D view settings">
      <header className={s.panelHead}>
        <h3 className={s.panelTitle}>View settings</h3>
        <IconButton size="sm" label="Hide view settings" icon={<ChevronDown {...ICON} />} onClick={() => p.onOpen(false)} aria-expanded={true} />
      </header>

      <div className={s.rows}>
        <RenderRows settings={p.settings} onChange={p.onChange} slices={p.slices} sliceUm={p.sliceUm} qualityNote={p.qualityNote} />
        {p.found && <FoundBlock settings={p.settings} onChange={p.onChange} found={p.found} foundClasses={p.foundClasses} />}
      </div>

      <PanelFoot onView={p.onView} onSave={p.onSave} saving={p.saving} canSave={p.canSave} />
      <div className={s.hint}>
        <p>
          Drag to rotate, <Kbd>Shift</Kbd> drag to pan, scroll to zoom.
        </p>
        {p.frameMs !== null && <p className={s.frame}>{Math.round(p.frameMs)} ms per frame</p>}
      </div>
    </section>
  );
}
