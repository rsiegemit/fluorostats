import { useEffect, useRef, type MutableRefObject, type RefObject } from "react";
import type { Axis } from "@/api/types";
import { useApp, type ViewMode } from "@/app/store";
import { typingIn } from "@/lib/shortcuts";
import { stepFor } from "./keys";

/** Q / W / E choose the view; O shows or hides the outlines of what was found; 1–9 a channel; A auto-contrasts. */
const MODE_KEYS: Record<string, ViewMode> = { q: "slice", w: "ortho", e: "3d" };
/** Z / Y / X: the slice across that axis (looking down, or from either side); M the maximum projection. */
const PLANE_KEYS: Record<string, Axis> = { z: "z", y: "y", x: "x" };
/** After G, a letter belongs to the go-to-workspace sequence (usePaletteShortcuts), not to the view. */
const SEQUENCE_MS = 1200;

interface Options {
  root: RefObject<HTMLElement | null>;
  enabled: boolean;
  stepAxis: Axis;
  stepLen: number;
  onFit: () => void;
  onZoom: (factor: number) => void;
  /** Set while the space bar is held (space + drag pans). */
  space: MutableRefObject<boolean>;
  /** Q / W / E; absent for a single-plane image, which has one view. */
  onMode?: (mode: ViewMode) => void;
  /** O. */
  onOutlines?: () => void;
  /** 1–9: show or hide that channel (0-based here). */
  onChannel?: (index: number) => void;
  /** A. */
  onAutoContrast?: () => void;
  /** Z / Y / X; absent for a single-plane image. */
  onPlane?: (axis: Axis) => void;
  /** M; absent for a single-plane image. */
  onMip?: () => void;
}

/** The view keys, which work in every view (3D included): true when `key` was one. */
function viewKey(key: string, o: Options): boolean {
  const mode = MODE_KEYS[key];
  if (mode && o.onMode) o.onMode(mode);
  else if (key === "o" && o.onOutlines) o.onOutlines();
  else if (/^[1-9]$/.test(key) && o.onChannel) o.onChannel(Number(key) - 1);
  else if (key === "a" && o.onAutoContrast) o.onAutoContrast();
  else if (PLANE_KEYS[key] && o.onPlane) o.onPlane(PLANE_KEYS[key]);
  else if (key === "m" && o.onMip) o.onMip();
  else return false;
  return true;
}

/** Widgets elsewhere that use the arrow keys themselves. */
const ownsArrows = (t: HTMLElement) =>
  !!t.closest("[role='listbox'], [role='tree'], [role='grid'], [role='menu'], [role='slider']");

/** The keys of the 2D views: space (held, to pan), plane steps, zoom and fit; true when `e` was one. */
function planeKey(e: KeyboardEvent, o: Options): boolean {
  if (e.key === " ") {
    if ((e.target as HTMLElement).closest("button, [role='slider'], a")) return false;
    o.space.current = true;
    return true;
  }
  const { index, setIndex } = useApp.getState();
  const next = stepFor(e.key, e.shiftKey, index[o.stepAxis], o.stepLen);
  if (next !== null) {
    if (next !== index[o.stepAxis]) setIndex(o.stepAxis, next);
    return true;
  }
  if (e.key === "+" || e.key === "=") o.onZoom(1.25);
  else if (e.key === "-" || e.key === "_") o.onZoom(1 / 1.25);
  else if (e.key === "f" || e.key === "F") o.onFit();
  else return false;
  return true;
}

/** Viewer shortcuts, active while focus is in the viewer, nowhere in particular,
    or the pointer is over the viewer: Q / W / E views, O outlines, 1–9 channels and
    A auto-contrast in every view;
    outside 3D (`enabled`) ↑ ↓ , . step a plane (Shift × 10), Home / End, + − zoom,
    F fit, space + drag pans. */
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
    let gAt = 0;
    const inScope = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const { root } = latest.current;
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typingIn(t)) return false;
      if (t === document.body || root.current?.contains(t)) return true;
      return hovered && !ownsArrows(t);
    };
    const onDown = (e: KeyboardEvent) => {
      if (!inScope(e)) return;
      const key = e.key.toLowerCase();
      const afterG = Date.now() - gAt < SEQUENCE_MS;
      gAt = key === "g" ? Date.now() : 0;
      if (!afterG && viewKey(key, latest.current)) {
        e.preventDefault();
        return;
      }
      if (latest.current.enabled && planeKey(e, latest.current)) e.preventDefault();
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
