// What the window's own buttons allow at the moment, so the menu bar's matching items
// agree with them: a view publishes its flag while it is shown, and the default returns
// when it goes.

import { useEffect } from "react";
import { create } from "zustand";

export interface MenuState {
  /** The screen's Run button is shown and disabled (nothing to run yet, or a problem to fix). */
  runBlocked: boolean;
  /** Experiment's "Save experiment…" can be used (conditions are set up). */
  canSave: boolean;
  /** A run is shown whose tables Export (⌘E) saves. */
  canExport: boolean;
}

const DEFAULTS: MenuState = { runBlocked: false, canSave: false, canExport: false };

export const useMenuState = create<MenuState>(() => DEFAULTS);

/** Publish `key` = `value` while the calling view is shown. */
export function useMenuFlag(key: keyof MenuState, value: boolean): void {
  useEffect(() => {
    useMenuState.setState({ [key]: value });
    return () => useMenuState.setState({ [key]: DEFAULTS[key] });
  }, [key, value]);
}
