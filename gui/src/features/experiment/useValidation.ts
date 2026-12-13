import { useEffect, useState } from "react";
import { api } from "@/api/client";
import type { Manifest } from "@/api/types";
import type { ManifestKind } from "./manifest";

export type Validation =
  | { state: "idle" | "checking"; problems: string[] }
  | { state: "ok"; problems: [] }
  | { state: "problems"; problems: string[] }
  | { state: "error"; problems: string[]; message: string };

/** The server's answer for each manifest asked about on this page, by kind and manifest: coming back to Experiment
    shows it at once, never checks the same experiment again with Run dimmed (r12 desktop X6). */
const answered = new Map<string, Validation>();

/** Forget the answers (files fixed in place since are checked afresh). */
export const forgetValidations = () => answered.clear();

/** Ask the server whether the manifest would run, ``delay`` ms after the last edit, once per manifest.
    ``local`` problems (known without asking) short-circuit the request. */
export function useValidation(kind: ManifestKind | null, manifest: Manifest | null, local: string[], delay = 350): Validation {
  const key = kind && manifest ? JSON.stringify([kind, manifest]) : "";
  const [result, setResult] = useState<Validation>(() => answered.get(key) ?? { state: "idle", problems: [] });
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
    const known = answered.get(key);
    if (known) {
      setResult(known);
      return;
    }
    let live = true;
    setResult((r) => ({ state: "checking", problems: r.problems }));
    const t = window.setTimeout(() => {
      api
        .validateManifest(kind, manifest)
        .then((p) => {
          const answer: Validation = p.ok ? { state: "ok", problems: [] } : { state: "problems", problems: p.problems };
          answered.set(key, answer);
          if (live) setResult(answer);
        })
        .catch((e: Error) => live && setResult({ state: "error", problems: [], message: e.message }));
    }, delay);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
    // key and localKey stand for kind, manifest and local by value
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, localKey, delay]);

  // files moved or renamed while the app was in the background are said once it is back: checked again quietly, the
  // last answer shown meanwhile, never Run dimmed (r15 Live/Dead R15-9)
  useEffect(() => {
    if (!kind || !manifest || local.length) return;
    const again = () => {
      if (document.visibilityState !== "visible") return;
      api
        .validateManifest(kind, manifest)
        .then((p) => {
          const answer: Validation = p.ok ? { state: "ok", problems: [] } : { state: "problems", problems: p.problems };
          answered.set(key, answer);
          setResult(answer);
        })
        .catch(() => undefined); // offline: the last answer stands until the next check
    };
    window.addEventListener("focus", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.removeEventListener("focus", again);
      document.removeEventListener("visibilitychange", again);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, localKey]);

  return result;
}
