import { useEffect, useState } from "react";
import { api } from "@/api/client";
import { basename } from "@/lib/format";
import { isMissing } from "@/lib/missing";

/** Why the data folder of a folder analysis cannot be read now (moved, renamed or deleted since it was chosen), or null.
    The folder is asked about when Experiment is shown and again when the window is focused or shown, as a manifest is
    (`useValidation`); the last answer stands meanwhile, and an answer that cannot be had (offline) says nothing. */
export function useFolderMissing(folder: string | null | undefined, enabled: boolean): string | null {
  const [gone, setGone] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || !folder) {
      setGone(null);
      return;
    }
    let live = true;
    const ask = () => {
      if (document.visibilityState !== "visible") return;
      api.files(folder).then(
        () => live && setGone(null),
        (e: unknown) => live && isMissing(e) && setGone(`${basename(folder)} cannot be found: it may have been moved or renamed. Open the dataset again to run.`),
      );
    };
    ask();
    window.addEventListener("focus", ask);
    document.addEventListener("visibilitychange", ask);
    return () => {
      live = false;
      window.removeEventListener("focus", ask);
      document.removeEventListener("visibilitychange", ask);
    };
  }, [folder, enabled]);
  return gone;
}
