// Stack headers: whether each stack can be read, and how it was imaged, from its file header alone
// (`POST /api/stack/headers`), seconds for hundreds of stacks. Run waits for these, not for the thumbnails
// (each a whole read), which keep loading after; a stack whose format is read only with its pixels is
// answered by its thumbnail. Each path is asked for once per page, many in one request.

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { api } from "@/api/client";
import type { StackHeader } from "@/api/types";
import { plainMessage } from "@/lib/plainMessage";

/** Paths asked for in one request: a long experiment's answers start arriving before all are read. */
const PER_REQUEST = 64;

let known: ReadonlyMap<string, StackHeader> = new Map();
const asked = new Set<string>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function learn(headers: readonly StackHeader[]) {
  known = new Map([...known, ...headers.map((h) => [h.path, h.state === "unreadable" ? { ...h, reason: plainMessage(h.reason) || h.reason } : h] as const)]);
  notify();
}

/** Ask the server about the stacks of `paths` not asked about yet. */
export function askHeaders(paths: readonly string[]): void {
  const fresh = [...new Set(paths)].filter((p) => !asked.has(p));
  fresh.forEach((p) => asked.add(p));
  for (let i = 0; i < fresh.length; i += PER_REQUEST) {
    const chunk = fresh.slice(i, i + PER_REQUEST);
    api.stackHeaders(chunk).then(learn, () =>
      // no answer (an older server, none at all): the thumbnails answer for these, as before
      learn(chunk.map((path) => ({ path, state: "unknown", reason: "", imaging: null }))),
    );
  }
}

/** Ask again about these stacks (files fixed in place since). */
export function forgetHeaders(paths: readonly string[]): void {
  paths.forEach((p) => asked.delete(p));
  known = new Map([...known].filter(([p]) => !paths.includes(p)));
  notify();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The headers of `paths` answered so far, by path; each is asked for (once) as it appears. */
export function useHeaders(paths: readonly string[]): ReadonlyMap<string, StackHeader> {
  const all = useSyncExternalStore(subscribe, () => known);
  const key = paths.join("\n");
  useEffect(() => {
    // `all` changes after a recheck too: the stacks dropped are asked for again
    if (key) askHeaders(key.split("\n"));
  }, [key, all]);
  return useMemo(() => new Map((key ? key.split("\n") : []).flatMap((p) => (all.has(p) ? [[p, all.get(p)!] as const] : []))), [key, all]);
}

/**
 * The channels most stacks of a dataset hold, by their headers (one stack imaged otherwise never stands for them), as the
 * settings name channels; empty while none is read, or when no one channel list is held by more stacks than any other.
 */
export function commonChannels(headers: ReadonlyMap<string, StackHeader>): { index: number; name: string; display_min: number; display_max: number }[] {
  const counts = new Map<string, number>();
  for (const h of headers.values()) {
    const key = h.state === "read" && h.channel_labels?.length ? JSON.stringify(h.channel_labels) : null;
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const ranked = [...counts].sort((a, b) => b[1] - a[1]);
  const [top, next] = ranked;
  if (!top || (next && next[1] === top[1])) return [];
  return (JSON.parse(top[0]) as string[]).map((name, index) => ({ index, name, display_min: 0, display_max: 0 }));
}
