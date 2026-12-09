// A desktop app shows no browser menu (Back, Reload, Inspect) on its chrome. A right-click
// still brings the platform's own menu where it is useful: in a text field, and on text that
// can be selected or is selected (Copy).

const TEXT = "input, textarea, [contenteditable='true'], table, pre, code, output, dl, [data-selectable], [role='tabpanel'] p, [role='tabpanel'] li, [role='tabpanel'] dd";

/** Whether a right-click on `target` should keep the platform's menu. */
export function keepsMenu(target: EventTarget | null, selection: string): boolean {
  if (selection.trim()) return true;
  return target instanceof Element && !!target.closest(TEXT);
}

/** Stops the browser's menu on the app's chrome; returns the uninstaller. */
export function installChromeMenuGuard(): () => void {
  const onMenu = (e: MouseEvent) => {
    if (!keepsMenu(e.target, window.getSelection()?.toString() ?? "")) e.preventDefault();
  };
  document.addEventListener("contextmenu", onMenu);
  return () => document.removeEventListener("contextmenu", onMenu);
}
