// The menu bar's own items that the platform's menus carry (tauri.ts builds them), named
// here once so the keyboard sheet (appMenu.ts menuShortcuts) lists the same words and keys.

/** The shell's zoom steps (zoom.rs `stepped`). */
export type ZoomStep = "in" | "out" | "reset";

/** View's last own items: the window's zoom, as a browser's View menu has it (WCAG 1.4.4: text the user can enlarge). */
export const ZOOM_KEYS: readonly { id: string; label: string; accelerator: string; step: ZoomStep }[] = [
  { id: "zoomReset", label: "Actual Size", accelerator: "CmdOrCtrl+0", step: "reset" },
  { id: "zoomIn", label: "Zoom In", accelerator: "CmdOrCtrl+=", step: "in" },
  { id: "zoomOut", label: "Zoom Out", accelerator: "CmdOrCtrl+-", step: "out" },
];

/** A Mac's File › Close Window, the app's own item: the system's would bring "Close All" (⌥⌘W) along, which a one-window app has no use for. */
export const CLOSE_WINDOW = { id: "closeWindow", label: "Close Window", accelerator: "CmdOrCtrl+W" } as const;
