import { useCallback, useEffect, useRef, useState } from "react";

/** Copy text to the clipboard; `copied` is true for a moment afterwards, `failed` if it could not. */
export function useCopy() {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 1600);
  }, []);
  return { copy, copied: state === "copied", failed: state === "failed" };
}
