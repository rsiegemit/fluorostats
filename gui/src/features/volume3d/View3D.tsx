import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Notice } from "@/components";
import type { ChannelDisplay, Overlay } from "@/app/store";
import type { StackMeta } from "@/api/types";
import { ControlsPanel, type Settings } from "./ControlsPanel";
import { clipRange, type ViewPreset } from "./geometry";
import { adaptQuality, QUALITY_LABEL, QUALITY_SPEC, stepsFor, type AdaptiveState } from "./quality";
import { VolumeRenderer } from "./renderer";
import { channelRgb, channelWindow } from "./transfer";
import { useFoundMesh, useVolumes } from "./useVolumes";
import s from "./Volume3D.module.css";

interface Props {
  meta: StackMeta;
  channels: ChannelDisplay[];
  drawn: number[];
  overlay: Overlay | null;
  /** Lower the quality on its own when frames are slow (off for scripted checks). */
  adaptive?: boolean;
}

const css = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

const PANEL_KEY = "fluorostats.view3d.settingsOpen";

/** Whether the user left the view settings open this session (closed by default, so the volume is uncovered). */
function readPanelOpen(): boolean {
  try {
    return window.sessionStorage.getItem(PANEL_KEY) === "1";
  } catch {
    return false;
  }
}

function writePanelOpen(open: boolean) {
  try {
    window.sessionStorage.setItem(PANEL_KEY, open ? "1" : "0");
  } catch {
    /* storage blocked: the choice just is not remembered */
  }
}

const isTyping =(el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.getAttribute("role") === "slider");

/** The 3D view of one open stack. Remounted per stack, so every GPU resource
    of the previous stack is released with it. */
export function View3D({ meta, channels, drawn, overlay, adaptive = true }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<VolumeRenderer | null>(null);
  const [ready, setReady] = useState(false);
  const [lost, setLost] = useState(false);
  const [generation, setGeneration] = useState(0);

  const slices = meta.shape[1];
  const [settings, setSettings] = useState<Settings>({
    mode: "mip",
    density: 0.5,
    quality: "balanced",
    depth: [0, slices - 1],
    surface: "surface",
    surfaceOpacity: 0.9,
  });
  const change = useCallback((patch: Partial<Settings>) => setSettings((cur) => ({ ...cur, ...patch })), []);
  const [panelOpen, setPanelOpenState] = useState(readPanelOpen);
  const setPanelOpen = useCallback((open: boolean) => {
    writePanelOpen(open);
    setPanelOpenState(open);
  }, []);
  const [qualityNote, setQualityNote] = useState<string | null>(null);
  const [frameMs, setFrameMs] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const { volumes, pending, error, retry } = useVolumes(meta.path, drawn, QUALITY_SPEC[settings.quality].maxDim);
  const showFound = !!overlay && overlay.visible;
  const mesh = useFoundMesh(showFound ? overlay.previewId : null);

  // Adaptive quality reads the latest values without re-creating the renderer.
  const live = useRef({ quality: settings.quality, adaptive, streaming: true, state: { slowFrames: 0 } as AdaptiveState });
  live.current.quality = settings.quality;
  live.current.adaptive = adaptive;
  live.current.streaming = pending > 0;

  const onFrame = useCallback((ms: number) => {
    setFrameMs(ms);
    const l = live.current;
    if (!l.adaptive || l.streaming) return;
    const { state, drop } = adaptQuality(l.state, l.quality, ms);
    l.state = state;
    if (drop) {
      setQualityNote(`Lowered to ${QUALITY_LABEL[drop]} to keep the view smooth on this computer.`);
      setSettings((cur) => ({ ...cur, quality: drop }));
    }
  }, []);

  // One renderer per mount (and per restart after a lost graphics context).
  useEffect(() => {
    const c = canvas.current!;
    const r = new VolumeRenderer(
      c,
      labels.current!,
      { found: css("--found", "#ff4fc4"), line: css("--text-3", "#727b86"), label: css("--text-3", "#727b86"), font: css("--font", "system-ui, sans-serif") },
      onFrame,
    );
    renderer.current = r;
    r.listenToKeys(wrap.current!);
    const lose = (e: Event) => {
      e.preventDefault();
      setLost(true);
    };
    c.addEventListener("webglcontextlost", lose);
    const ro = new ResizeObserver(([entry]) => {
      const box = entry?.contentRect;
      if (box && box.width > 0 && box.height > 0) r.resize(box.width, box.height);
    });
    ro.observe(wrap.current!);
    setReady(true);
    return () => {
      ro.disconnect();
      c.removeEventListener("webglcontextlost", lose);
      r.dispose();
      renderer.current = null;
      setReady(false);
    };
  }, [onFrame, generation]);

  const fitted = useRef(false);
  useEffect(() => {
    if (!ready || !volumes) return;
    renderer.current?.setVolumes(volumes, !fitted.current);
    fitted.current = true;
  }, [ready, volumes]);

  useEffect(() => {
    if (!ready) return;
    renderer.current?.setLooks(drawn.map((i) => ({ rgb: channelRgb(channels[i]!), window: channelWindow(channels[i]!) })));
  }, [ready, channels, drawn]);

  useEffect(() => {
    if (ready) renderer.current?.setMode(settings.mode);
  }, [ready, settings.mode]);
  useEffect(() => {
    if (ready) renderer.current?.setDensity(settings.density);
  }, [ready, settings.density]);
  useEffect(() => {
    if (ready) renderer.current?.setSteps(stepsFor(settings.quality, false), stepsFor(settings.quality, true));
  }, [ready, settings.quality]);
  useEffect(() => {
    if (ready) renderer.current?.setClip(clipRange(settings.depth[0], settings.depth[1], slices));
  }, [ready, settings.depth, slices]);
  useEffect(() => {
    if (ready) renderer.current?.setMeshStyle(settings.surface, settings.surfaceOpacity);
  }, [ready, settings.surface, settings.surfaceOpacity]);
  useEffect(() => {
    if (ready) renderer.current?.setMesh(showFound && mesh.data ? mesh.data : null);
  }, [ready, showFound, mesh.data]);

  const view = useCallback((preset: ViewPreset | "reset") => renderer.current?.view(preset === "reset" ? "oblique" : preset), []);

  // R resets; 1, 2, 3 pick top, side and oblique. Only when focus is here or nowhere in particular.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      const t = e.target;
      if (t instanceof Node && t !== document.body && !root.current?.contains(t)) return;
      const preset = ({ r: "reset", R: "reset", "1": "top", "2": "side", "3": "oblique" } as const)[e.key as "r"];
      if (!preset) return;
      e.preventDefault();
      view(preset);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view]);

  const save = async () => {
    const r = renderer.current;
    if (!r) return;
    setSaving(true);
    setSaveError(null);
    try {
      const blob = await r.snapshot();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${meta.name.replace(/\.[^.]+$/, "")} 3D.png`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "The picture could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const found = useMemo(() => {
    if (!showFound) return null;
    if (mesh.isError) return { state: "error" as const, message: "The surface could not be built. Run the preview again." };
    if (!mesh.data) return { state: "loading" as const };
    return { state: mesh.data.indices.length > 0 ? ("ready" as const) : ("empty" as const) };
  }, [showFound, mesh.isError, mesh.data]);

  const sliceUm = meta.voxel_size_um[0];
  const restart = () => {
    setLost(false);
    fitted.current = false;
    setGeneration((g) => g + 1);
  };

  return (
    <div ref={root} className={s.root}>
      <div
        ref={wrap}
        className={s.stage}
        tabIndex={0}
        role="application"
        aria-roledescription="3D view"
        aria-label={`3D view of ${meta.name}. Drag or use the arrow keys with Shift to rotate; R resets the view; 1, 2 and 3 show top, side and oblique views.`}
        onPointerDown={() => wrap.current?.focus({ preventScroll: true })}
      >
        <canvas key={generation} ref={canvas} className={s.canvas} onDoubleClick={() => view("reset")} onContextMenu={(e) => e.preventDefault()} />
        <canvas ref={labels} className={s.labels} aria-hidden="true" />
      </div>

      {pending > 0 && !error && (
        <div className={s.loading} role="status">
          <div className={s.loadingLine} />
          <span className={s.loadingText}>{volumes ? "Loading the new quality level…" : pending > 1 ? `Loading ${pending} channels…` : "Loading the volume…"}</span>
        </div>
      )}

      {(error || lost || saveError) && (
        <div className={s.notices}>
          {error && (
            <Notice tone="error" title="The volume could not be loaded">
              {error.message}{" "}
              <Button size="sm" variant="ghost" onClick={retry}>
                Try again
              </Button>
            </Notice>
          )}
          {lost && (
            <Notice tone="warn" title="The graphics card reset the 3D view">
              This can happen when another program needs the graphics card.{" "}
              <Button size="sm" variant="ghost" onClick={restart}>
                Restart 3D view
              </Button>
            </Notice>
          )}
          {saveError && <Notice tone="error">{saveError}</Notice>}
        </div>
      )}

      <div className={s.panelDock}>
        <ControlsPanel
          open={panelOpen}
          onOpen={setPanelOpen}
          settings={settings}
          onChange={(patch) => {
            if (patch.quality) {
              setQualityNote(null);
              live.current.state = { slowFrames: 0 };
            }
            change(patch);
          }}
          slices={slices}
          sliceUm={sliceUm}
          qualityNote={qualityNote}
          found={found}
          onView={view}
          onSave={save}
          saving={saving}
          canSave={!!volumes && !lost}
          frameMs={frameMs}
        />
      </div>
    </div>
  );
}
