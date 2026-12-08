import { memo, useEffect, useRef, type CSSProperties } from "react";
import { createCompositor, type Compositor } from "./compositor";
import type { ChannelLook } from "./maths";
import type { Plane } from "./planes";

interface Props {
  planes: (Plane | null)[];
  looks: (ChannelLook | null)[];
  cols: number;
  rows: number;
  pane: number;
  className?: string;
  style?: CSSProperties;
}

/** One composited plane. Redraws only when its planes or display settings change. */
export const PlaneCanvas = memo(function PlaneCanvas({ planes, looks, cols, rows, pane, className, style }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const comp = useRef<Compositor | null>(null);

  useEffect(() => {
    comp.current = createCompositor(ref.current!);
    return () => {
      comp.current?.dispose();
      comp.current = null;
    };
  }, []);

  useEffect(() => {
    // A plane of another size is a leftover from the previous view: skip it.
    const fitting = planes.map((p) => (p && p.width === cols && p.height === rows ? p : null));
    comp.current?.draw(fitting, looks, cols, rows);
  }, [planes, looks, cols, rows]);

  return <canvas ref={ref} data-pane={pane} className={className} style={style} aria-hidden="true" />;
});
