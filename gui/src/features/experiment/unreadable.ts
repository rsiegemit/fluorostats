// Stacks the server cannot read (its thumbnail answers 204 for them): each tile, its
// condition and the run's footer say so in words, not by an empty picture alone (WCAG 1.1.1,
// 1.3.1). Why each cannot be read is its metadata's error ("the file is empty (0 bytes)").

import { useSyncExternalStore } from "react";
import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/client";
import { keys } from "@/api/hooks";
import { basename, fileStem } from "@/lib/format";

let found: readonly string[] = [];
const listeners = new Set<() => void>();

/** Note `path` as one the server cannot read. */
export function markUnreadable(path: string): void {
  if (found.includes(path)) return;
  found = [...found, path];
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Why `file` cannot be read, from the server's "cannot read a.tif: a.tif: the file is empty (0 bytes)"; a plain phrase until it says. */
export function reasonOf(message: string | undefined, file: string): string {
  const at = message?.lastIndexOf(`${file}: `) ?? -1;
  return message && at >= 0 ? message.slice(at + file.length + 2) : "it can't be read";
}

/** Each of `paths` the server cannot read, with why. */
export function useUnreadable(paths: readonly string[]): ReadonlyMap<string, string> {
  const all = useSyncExternalStore(subscribe, () => found);
  const bad = [...new Set(paths.filter((p) => all.includes(p)))];
  const metas = useQueries({ queries: bad.map((p) => ({ queryKey: keys.meta(p), queryFn: () => api.meta(p), staleTime: Infinity })) });
  return new Map(bad.map((p, i) => [p, reasonOf(metas[i]?.error?.message, basename(p))]));
}

/** "3 files can't be read: a — the file is empty (0 bytes); …. The run measures the rest and lists these as not measured." */
export function unreadableSentence(reasons: ReadonlyMap<string, string>): string | null {
  if (!reasons.size) return null;
  const listed = [...reasons].map(([p, why]) => `${fileStem(basename(p))} — ${why.replace(/\.$/, "")}`).join("; ");
  const head = reasons.size === 1 ? "1 file can't be read" : `${reasons.size} files can't be read`;
  return `${head}: ${listed}. The run measures the rest and lists ${reasons.size === 1 ? "it" : "these"} as not measured.`;
}
