import { useCallback, useState } from "react";
import type { Settings } from "./ControlsPanel";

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

/** The 3D view's settings (starting with the full depth of a `slices`-slice stack) and whether their panel is open. */
export function useViewSettings(slices: number) {
  const [settings, setSettings] = useState<Settings>({
    mode: "mip",
    density: 0.5,
    quality: "balanced",
    depth: [0, slices - 1],
    surface: "surface",
    surfaceOpacity: 0.9,
    zStretch: 1,
  });
  const change = useCallback((patch: Partial<Settings>) => setSettings((cur) => ({ ...cur, ...patch })), []);
  const [panelOpen, setPanelOpenState] = useState(readPanelOpen);
  const setPanelOpen = useCallback((open: boolean) => {
    writePanelOpen(open);
    setPanelOpenState(open);
  }, []);

  return { settings, change, panelOpen, setPanelOpen };
}
