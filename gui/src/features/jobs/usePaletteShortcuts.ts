import { useEffect, type RefObject } from "react";
import { useNavigate } from "react-router-dom";
import { singleKeysOn } from "@/lib/shortcuts";
import { GO } from "./paletteCommands";
import { modKey } from "@/lib/useModKey";

const typing = (el: Element | null) =>
  !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el as HTMLElement).isContentEditable);

const OPEN_EVENT = "fluorostats:palette";

/** Open the palette from a control (the top bar's search button). */
export const openPalette = () => window.dispatchEvent(new Event(OPEN_EVENT));

/** Global keys: ⌘K (Ctrl+K off a Mac) toggles the palette; "g" then e / x / r jumps between workspaces. */
export function usePaletteShortcuts(dialog: RefObject<HTMLDialogElement>, show: () => void, close: () => void) {
  const navigate = useNavigate();

  useEffect(() => {
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, [show]);

  useEffect(() => {
    let goPending = 0;
    const onKey = (e: KeyboardEvent) => {
      if (modKey(e) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (dialog.current?.open) close();
        else show();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || dialog.current?.open || typing(document.activeElement) || !singleKeysOn()) return;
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
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog, show, close, navigate]);
}
