import { useEffect, useState } from "react";
import { api } from "@/api/client";
import type { Manifest } from "@/api/types";
import type { ManifestKind } from "./manifest";

export type Validation =
  | { state: "idle" | "checking"; problems: string[] }
  | { state: "ok"; problems: [] }
  | { state: "problems"; problems: string[] }
  | { state: "error"; problems: string[]; message: string };

/** Ask the server whether the manifest would run, ``delay`` ms after the last edit.
    ``local`` problems (known without asking) short-circuit the request. */
export function useValidation(kind: ManifestKind | null, manifest: Manifest | null, local: string[], delay = 350): Validation {
  const [result, setResult] = useState<Validation>({ state: "idle", problems: [] });
  const key = kind && manifest ? JSON.stringify([kind, manifest]) : "";
  const localKey = local.join("\n");

  useEffect(() => {
    if (!kind || !manifest) {
      setResult({ state: "idle", problems: [] });
      return;
    }
    if (local.length) {
      setResult({ state: "problems", problems: local });
      return;
    }
    let live = true;
    setResult((r) => ({ state: "checking", problems: r.problems }));
    const t = window.setTimeout(() => {
      api
        .validateManifest(kind, manifest)
        .then((p) => live && setResult(p.ok ? { state: "ok", problems: [] } : { state: "problems", problems: p.problems }))
        .catch((e: Error) => live && setResult({ state: "error", problems: [], message: e.message }));
    }, delay);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
    // key and localKey stand for kind, manifest and local by value
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, localKey, delay]);

  return result;
}
