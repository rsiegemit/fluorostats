import { useCallback, useEffect, useRef, useState } from "react";
import { host } from "./host";

/** How long "Copied" (or "Could not copy") stays before the words return. */
const COPIED_MS = 1600;

/** Copy text to the clipboard; `copied` is true for a moment afterwards, `failed` if it could not. */
export function useCopy() {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = useCallback(async (text: string) => {
    try {
      await host.copyText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), COPIED_MS);
  }, []);
  /** The copy button's words: `idle` until a copy, then "Copied" or "Could not copy" for a moment. */
  const label = (idle: string) => (state === "copied" ? "Copied" : state === "failed" ? "Could not copy" : idle);
  return { copy, copied: state === "copied", failed: state === "failed", label };
}
