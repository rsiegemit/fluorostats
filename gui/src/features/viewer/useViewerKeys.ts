import { useEffect, useRef, type MutableRefObject, type RefObject } from "react";
import type { Axis } from "@/api/types";
import { useApp } from "@/app/store";
import { stepFor } from "./keys";

interface Options {
  root: RefObject<HTMLElement | null>;
  enabled: boolean;
  stepAxis: Axis;
  stepLen: number;
  onFit: () => void;
  onZoom: (factor: number) => void;
  /** Set while the space bar is held (space + drag pans). */
  space: MutableRefObject<boolean>;
}

const typing = (t: HTMLElement) => !!t.closest("input, textarea, select, [contenteditable='true']");
/** Widgets elsewhere that use the arrow keys themselves. */
const ownsArrows = (t: HTMLElement) =>
  !!t.closest("[role='listbox'], [role='tree'], [role='grid'], [role='menu'], [role='slider']");

/** Viewer shortcuts, active while focus is in the viewer, nowhere in particular,
    or the pointer is over the viewer: ↑ ↓ , . step a plane (Shift × 10),
    Home / End, + − zoom, F fit, space + drag pans. */
export function useViewerKeys(o: Options) {
  const latest = useRef(o);
  latest.current = o;

  useEffect(() => {
    const el = latest.current.root.current;
    let hovered = false;
    const enter = () => (hovered = true);
    const leave = () => (hovered = false);
    el?.addEventListener("pointerenter", enter);
    el?.addEventListener("pointerleave", leave);
    const inScope = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const { root, enabled } = latest.current;
      if (!enabled || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typing(t)) return false;
      if (t === document.body || root.current?.contains(t)) return true;
      return hovered && !ownsArrows(t);
    };
    const onDown = (e: KeyboardEvent) => {
      if (!inScope(e)) return;
      const { stepAxis, stepLen, onFit, onZoom, space } = latest.current;
      if (e.key === " ") {
        if ((e.target as HTMLElement).closest("button, [role='slider'], a")) return;
        e.preventDefault();
        space.current = true;
        return;
      }
      const { index, setIndex } = useApp.getState();
      const next = stepFor(e.key, e.shiftKey, index[stepAxis], stepLen);
      if (next !== null) {
        e.preventDefault();
        if (next !== index[stepAxis]) setIndex(stepAxis, next);
        return;
      }
      if (e.key === "+" || e.key === "=") onZoom(1.25);
      else if (e.key === "-" || e.key === "_") onZoom(1 / 1.25);
      else if (e.key === "f" || e.key === "F") onFit();
      else return;
      e.preventDefault();
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === " ") latest.current.space.current = false;
    };
    const onBlur = () => {
      latest.current.space.current = false;
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", onBlur);
    return () => {
      el?.removeEventListener("pointerenter", enter);
      el?.removeEventListener("pointerleave", leave);
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);
}
