import { useEffect, useState } from "react";

/** How often a running clock (a duration, a time left) counts on: once a second. */
export const CLOCK_TICK_MS = 1000;

/** The current time in seconds, refreshed every `intervalMs` (for running durations). */
export function useNow(intervalMs: number = CLOCK_TICK_MS): number {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now() / 1000), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}
