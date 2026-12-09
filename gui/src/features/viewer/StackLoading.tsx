import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Listing } from "@/api/types";
import { keys } from "@/api/hooks";
import { ProgressLine } from "@/components";
import { ELAPSED_TICK_MS, estimate, fmtRemaining, recall, remember } from "@/lib/eta";
import { basename, dirname } from "@/lib/format";
import s from "./Viewer.module.css";

/** How fast this computer reads stacks (bytes per second), remembered across sessions. */
const READ_SPEED = "read:bytes-per-s";
/** Reads faster than this were served from the server's memory, not the disk: not a speed. */
const MIN_TIMED_S = 0.5;

/** The stack's size from the library listing already loaded for its folder, if any. */
export function useListedSize(path: string): number | null {
  const listing = useQueryClient().getQueryData<Listing>(keys.files(dirname(path)));
  return listing?.entries.find((e) => e.path === path)?.size ?? null;
}

/** Remembers how fast a stack of `size` bytes was read, when `pending` turns false. */
export function useReadSpeed(pending: boolean, ok: boolean, size: number | null): void {
  const started = useRef<number | null>(null);
  useEffect(() => {
    if (pending) {
      started.current = Date.now();
      return;
    }
    const took = started.current === null ? 0 : (Date.now() - started.current) / 1000;
    started.current = null;
    if (ok && size && took >= MIN_TIMED_S) remember(READ_SPEED, size / took);
  }, [pending, ok, size]);
}

/** "Reading <stack>": a bar and the time left, estimated from its size and earlier reads. */
export function StackLoading({ path }: { path: string }) {
  const size = useListedSize(path);
  const speed = recall(READ_SPEED);
  const expected = size !== null && speed !== null ? size / speed : null;
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ELAPSED_TICK_MS);
    return () => clearInterval(t);
  }, []);
  const elapsed = (now - startedAt) / 1000;
  const est = estimate(elapsed, expected);
  const hint =
    est.remaining !== null
      ? fmtRemaining(est.remaining)
      : expected !== null
        ? "Taking longer than usual: the file may be on a slow or network drive."
        : "Large stacks can take several seconds the first time.";
  return (
    <div className={s.status} role="status">
      <span>Reading {basename(path)}</span>
      <ProgressLine fraction={est.fraction} label={`Reading ${basename(path)}`} className={s.statusBar} />
      <span className={s.statusHint}>{hint}</span>
    </div>
  );
}
