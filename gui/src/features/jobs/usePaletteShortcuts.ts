import { useEffect, type RefObject } from "react";
import { useNavigate } from "react-router-dom";
import { GO } from "./paletteCommands";

export const OPEN_EVENT = "fluorostats:command-palette";

const typing = (el: Element | null) =>
  !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el as HTMLElement).isContentEditable);

/** Global keys: ⌘K / Ctrl+K toggles the palette; "g" then e / x / r jumps between workspaces. */
export function usePaletteShortcuts(dialog: RefObject<HTMLDialogElement>, show: () => void, close: () => void) {
  const navigate = useNavigate();

  useEffect(() => {
    let goPending = 0;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (dialog.current?.open) close();
        else show();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || dialog.current?.open || typing(document.activeElement)) return;
      const key = e.key.toLowerCase();
      if (goPending && Date.now() - goPending < 1200) {
        const target = GO.find((g) => g.key === key);
        goPending = 0;
        if (target) {
          e.preventDefault();
          navigate(target.to);
        }
        return;
      }
      if (key === "g") goPending = Date.now();
    };
    const onOpen = () => show();
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, [dialog, show, close, navigate]);
}
