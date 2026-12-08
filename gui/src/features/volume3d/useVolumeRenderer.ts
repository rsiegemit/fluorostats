import { useCallback, useEffect, useRef, useState } from "react";
import type { VolumeData } from "@/api/types";
import type { ViewPreset } from "./geometry";
import { VolumeRenderer, type Theme } from "./renderer";

const css = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

const readTheme = (): Theme => ({
  found: css("--found", "#ff4fc4"),
  line: css("--text-3", "#727b86"),
  label: css("--text-3", "#727b86"),
  font: css("--font", "system-ui, sans-serif"),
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

  const view = useCallback((preset: ViewPreset | "reset") => renderer.current?.view(preset === "reset" ? "oblique" : preset), []);
  const restart = () => {
    setLost(false);
    fitted.current = false;
    setGeneration((g) => g + 1);
  };

  return { wrap, canvas, labels, renderer, ready, lost, generation, view, restart };
}
