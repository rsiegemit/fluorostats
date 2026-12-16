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

/** Ask the server again whether `manifest` would run, if the window is shown: its answer kept for `key` and handed to `show`;
    a failure to ask (offline) leaves the last answer standing. */
function askQuietly(kind: ManifestKind, manifest: Manifest, key: string, show: (answer: Validation) => void): void {
  if (document.visibilityState !== "visible") return;
  api
    .validateManifest(kind, manifest)
    .then((p) => {
      const answer: Validation = p.ok ? { state: "ok", problems: [] } : { state: "problems", problems: p.problems };
      answered.set(key, answer);
      show(answer);
    })
    .catch(() => undefined);
}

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

  // files moved or renamed while the app was in the background, or while another screen was shown, are said once it is back
  // or Experiment is shown again: checked again quietly, the last answer shown meanwhile, never Run dimmed (r15 Live/Dead R15-9)
  useEffect(() => {
    if (!kind || !manifest || local.length) return;
    let live = true;
    const again = () => askQuietly(kind, manifest, key, (answer) => live && setResult(answer)); // not over the answer to an experiment edited since
    if (answered.has(key)) again(); // shown again with an answer from before: the folder may have moved since
    window.addEventListener("focus", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      live = false;
      window.removeEventListener("focus", again);
      document.removeEventListener("visibilitychange", again);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, localKey]);

  return result;
}
