import { useCallback, useEffect, useRef, useState } from "react";
import type { VolumeData } from "@/api/types";
import type { ViewPreset } from "./geometry";
import { cssVar } from "@/lib/color";
import { useApp } from "@/app/store";
import { renderCamera } from "./geometry";
import { VolumeRenderer, type Theme } from "./renderer";
import { OBJECT_TOKENS } from "@/features/viewer/overlayDisplay";

/** The tokens the renderer draws with: the box in the tertiary ink, its µm labels in the secondary. */
export const THEME_TOKENS = { found: "--found", found2: "--found-2", line: "--ink-3", label: "--ink-2", font: "--font", ground: "--image-ground", size: "--text-xs", halo: "--image-halo", sky: "--light-sky", lightGround: "--light-ground", key: "--light-key" } as const;

/** The design tokens the renderer draws with; read in an effect, so the stylesheet is loaded. */
const readTheme = (): Theme => ({
  found: cssVar(THEME_TOKENS.found),
  found2: cssVar(THEME_TOKENS.found2),
  line: cssVar(THEME_TOKENS.line),
  label: cssVar(THEME_TOKENS.label),
  font: cssVar(THEME_TOKENS.font),
  ground: cssVar(THEME_TOKENS.ground),
  size: cssVar(THEME_TOKENS.size),
  halo: cssVar(THEME_TOKENS.halo),
  sky: cssVar(THEME_TOKENS.sky),
  lightGround: cssVar(THEME_TOKENS.lightGround),
  key: cssVar(THEME_TOKENS.key),
  objects: OBJECT_TOKENS.map((t) => cssVar(t)),
});

/** The renderer's lifetime: one per mount (and per restart after a lost graphics
    context), fed the `volumes` once they are ready. The refs go on the elements it draws into. */
export function useVolumeRenderer(onFrame: (ms: number) => void, volumes: VolumeData[] | null) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<VolumeRenderer | null>(null);
  const [ready, setReady] = useState(false);
  const [lost, setLost] = useState(false);
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    const c = canvas.current!;
    const r = new VolumeRenderer(c, labels.current!, readTheme(), onFrame);
    renderer.current = r;
    r.listenToKeys(wrap.current!);
    // the camera a "3D render…" export starts from
    const offCamera = r.onCamera((dir) => useApp.getState().setCamera3d(renderCamera(dir)));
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
      offCamera();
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

  const view = useCallback((preset: ViewPreset | "reset") => renderer.current?.view(preset === "reset" ? "oblique" : preset), []);
  const restart = () => {
    setLost(false);
    fitted.current = false;
    setGeneration((g) => g + 1);
  };

  return { wrap, canvas, labels, renderer, ready, lost, generation, view, restart };
}
