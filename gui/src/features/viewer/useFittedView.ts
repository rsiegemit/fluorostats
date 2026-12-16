import { useCallback, useEffect, useRef, useState } from "react";
import type { Layout } from "./layout";
import { fitView, zoomAt, type View } from "./view";

/** The pan/zoom of the viewer under `root`: refit whenever the layout changes
    (`layoutKey`) or the window resizes while it is still fitted; `pad` pixels kept around it. */
export function useFittedView(layout: Layout, layoutKey: string, pad = 56) {
  const root = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [view, setView] = useState<View | null>(null);
  const fitted = useRef(true);
  useEffect(() => {
    const el = root.current!;
    const ro = new ResizeObserver(([e]) => e && setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fit = useCallback(() => {
    if (!size) return;
    fitted.current = true;
    setView(fitView(layout.width, layout.height, size.w, size.h, pad));
  }, [layout, size, pad]);
  const lastKey = useRef("");
  useEffect(() => {
    if (lastKey.current !== layoutKey || fitted.current) fit();
    lastKey.current = layoutKey;
  }, [layoutKey, fit]);
  const changeView = useCallback((v: View) => {
    fitted.current = false;
    setView(v);
  }, []);
  const zoomBy = useCallback(
    (f: number) => size && view && changeView(zoomAt(view, f, size.w / 2, size.h / 2)),
    [size, view, changeView],
  );

  return { root, view, fit, changeView, zoomBy };
}
