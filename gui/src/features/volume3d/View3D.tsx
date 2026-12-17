import { useMemo, useRef, type RefObject } from "react";
import { Button, Notice, ProgressLine } from "@/components";
import type { ChannelDisplay, Overlay } from "@/app/store";
import type { StackMeta } from "@/api/types";
import { ControlsPanel, type Settings } from "./ControlsPanel";
import { QUALITY_SPEC } from "./quality";
import { useAdaptiveQuality } from "./useAdaptiveQuality";
import { useRendererSync } from "./useRendererSync";
import { useSnapshotSave } from "./useSnapshotSave";
import { useViewSettings } from "./useViewSettings";
import { useViewShortcuts } from "./useViewShortcuts";
import { useVolumeRenderer } from "./useVolumeRenderer";
import { useFoundMesh, useFoundStatus, useVolumes } from "./useVolumes";
import { foundClasses, showsObjects, useFoundClassNames, type FoundClass } from "@/features/viewer/overlayDisplay";

const NO_CLASSES: FoundClass[] = [];
import s from "./Volume3D.module.css";

interface Props {
  meta: StackMeta;
  channels: ChannelDisplay[];
  drawn: number[];
  overlay: Overlay | null;
  /** Lower the quality on its own when frames are slow (off for scripted checks). */
  adaptive?: boolean;
}

interface CanvasProps {
  wrap: RefObject<HTMLDivElement>;
  canvas: RefObject<HTMLCanvasElement>;
  labels: RefObject<HTMLCanvasElement>;
  /** Changes when the renderer restarts, so the canvas is replaced with a fresh graphics context. */
  generation: number;
  name: string;
  onReset: () => void;
}

/** The focusable region that owns the 3D keyboard controls, with the volume canvas and its axis labels. */
function VolumeCanvas({ wrap, canvas, labels, generation, name, onReset }: CanvasProps) {
  return (
    <div
      ref={wrap}
      className={s.stage}
      tabIndex={0}
      role="application"
      aria-roledescription="3D view"
      aria-label={`3D view of ${name}. Drag or use the arrow keys with Shift to rotate; R resets the view; Shift with 1, 2 or 3 shows the top, side or oblique view.`}
      onPointerDown={() => wrap.current?.focus({ preventScroll: true })}
    >
      <canvas key={generation} ref={canvas} className={s.canvas} onDoubleClick={onReset} onContextMenu={(e) => e.preventDefault()} />
      <canvas ref={labels} className={s.labels} aria-hidden="true" />
    </div>
  );
}

/** The thin progress line while volumes stream in. */
function LoadingNote({ pending, reloading, fraction }: { pending: number; reloading: boolean; fraction: number | null }) {
  const what = reloading ? "Loading the new quality level" : pending > 1 ? `Loading ${pending} channels` : "Loading the volume";
  return (
    <div className={s.loading} role="status">
      <ProgressLine fraction={fraction} label={what} className={s.loadingLine} />
      <span className={s.loadingText}>
        {what}… {fraction !== null && `${Math.round(fraction * 100)} %`}
      </span>
    </div>
  );
}

interface NoticesProps {
  error: Error | null;
  onRetry: () => void;
  lost: boolean;
  onRestart: () => void;
  saveError: string | null;
}

/** What went wrong: volumes that did not load, a reset graphics card, or a picture that did not save. */
function VolumeNotices({ error, onRetry, lost, onRestart, saveError }: NoticesProps) {
  if (!error && !lost && !saveError) return null;
  return (
    <div className={s.notices}>
      {error && (
        <Notice tone="error" title="The volume could not be loaded">
          {error.message}{" "}
          <Button size="sm" variant="quiet" onClick={onRetry}>
            Try again
          </Button>
        </Notice>
      )}
      {lost && (
        <Notice tone="warn" live title="The graphics card reset the 3D view">
          This can happen when another program needs the graphics card.{" "}
          <Button size="sm" variant="quiet" onClick={onRestart}>
            Restart 3D view
          </Button>
        </Notice>
      )}
      {saveError && <Notice tone="error">{saveError}</Notice>}
    </div>
  );
}

/** The 3D view of one open stack. Remounted per stack, so every GPU resource
    of the previous stack is released with it. */
export function View3D({ meta, channels, drawn, overlay, adaptive = true }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const slices = meta.shape[1];
  const { settings, change, panelOpen, setPanelOpen } = useViewSettings(slices);

  const { volumes, pending, fraction, error, retry } = useVolumes(meta.path, drawn, QUALITY_SPEC[settings.quality].maxDim);
  const showFound = !!overlay && overlay.visible;
  const names = useFoundClassNames(overlay ?? null);
  const objects = showsObjects(overlay ?? null);
  const classes = overlay ? (objects ? foundClasses(undefined) : foundClasses(names)) : NO_CLASSES;
  const mesh = useFoundMesh(showFound ? overlay.previewId : null, classes, objects);
  const found = useFoundStatus(showFound, mesh);
  const meshTokens = useMemo(() => classes.map((c) => c.token), [classes]);

  const quality = useAdaptiveQuality(settings.quality, adaptive, pending > 0, change);
  const gl = useVolumeRenderer(quality.onFrame, volumes);
  useRendererSync({ renderer: gl.renderer, ready: gl.ready, channels, drawn, settings, slices, showFound, meshData: mesh.data, meshTokens });
  useViewShortcuts(root, gl.view);
  const { save, saving, saveError } = useSnapshotSave(gl.renderer, meta.name);

  const onChange = (patch: Partial<Settings>) => {
    if (patch.quality) quality.reset();
    change(patch);
  };

  return (
    <div ref={root} className={s.root}>
      <VolumeCanvas wrap={gl.wrap} canvas={gl.canvas} labels={gl.labels} generation={gl.generation} name={meta.name} onReset={() => gl.view("reset")} />
      {pending > 0 && !error && <LoadingNote pending={pending} reloading={!!volumes} fraction={fraction} />}
      <VolumeNotices error={error} onRetry={retry} lost={gl.lost} onRestart={gl.restart} saveError={saveError} />

      <div className={s.panelDock}>
        <ControlsPanel
          open={panelOpen}
          onOpen={setPanelOpen}
          settings={settings}
          onChange={onChange}
          slices={slices}
          sliceUm={meta.voxel_size_um[0]}
          qualityNote={quality.qualityNote}
          found={found}
          foundClasses={classes}
          onView={gl.view}
          onSave={save}
          saving={saving}
          canSave={!!volumes && !gl.lost}
          frameMs={quality.frameMs}
        />
      </div>
    </div>
  );
}
