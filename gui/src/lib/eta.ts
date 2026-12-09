// How long is left: projected from the rate so far (a batch run's stacks), or
// estimated from how long the same work took before on this computer (a preview,
// reading a stack). Estimates are remembered in this browser only.

import { safeLocalStorage } from "./storage";

const STORE = "fluorostats.durations";
/** Past durations kept per kind of work, newest first. */
const KEEP = 50;
/** How often an elapsed-time line (a preview, a stack loading) counts on. */
export const ELAPSED_TICK_MS = 250;
/** An estimate never shows done before the work is: the bar stops short of full. */
const CAP = 0.95;
/** The least a countdown shows while work is under way (fmtRemaining says "a few seconds left"). */
const FEW_SECONDS = 1;

/** What a projection of a run's items rests on besides its count: when the first item was seen
    finish (s into the run; null when it finished before anyone watched), and the seconds per item
    earlier runs of the same work took on this computer (null before any). */
export interface Pace {
  firstAt: number | null;
  remembered: number | null;
}
const NO_PACE: Pace = { firstAt: null, remembered: null };
/** Items seen finish before the run's own pace outweighs the remembered one. */
const OWN_PACE_FROM = 3;

/** Seconds per item from the run itself: the time between the first item and the latest (the first
    also carries the start-up, and items run side by side finish together); null before two. */
function ownPace(done: number, elapsed: number, firstAt: number | null): number | null {
  if (done < 2) return null;
  return firstAt !== null && elapsed > firstAt ? (elapsed - firstAt) / (done - 1) : elapsed / done;
}

/**
 * Seconds left once `done` of `total` items took `elapsed` s: from the run's own pace once it has
 * one, else from the remembered pace; null with no basis for a number (never a guess from one item).
 */
export function projectRemaining(done: number, total: number | null, elapsed: number, pace: Pace = NO_PACE): number | null {
  if (total === null || done >= total || elapsed <= 0) return null;
  const own = ownPace(done, elapsed, pace.firstAt);
  const perItem = (done >= OWN_PACE_FROM ? own : null) ?? pace.remembered ?? own;
  if (perItem === null) return null;
  return done === 0 ? Math.max(0, perItem * total - elapsed) : perItem * (total - done);
}

/** A projection made when an item finished: `left` seconds, at time `at`, after `done` items. */
export interface EtaAnchor {
  done: number;
  at: number;
  left: number;
}

/**
 * Seconds left, counting down between items rather than up: the projection is made once,
 * when an item finishes (`anchor` is renewed then), and only the time since then is taken
 * off it. It holds at a few seconds rather than reach 0 while an item is still under way.
 */
export function countdown(anchor: EtaAnchor | null, done: number, total: number | null, elapsed: number, now: number, pace: Pace = NO_PACE): EtaAnchor | null {
  if (anchor && anchor.done === done) return anchor;
  const left = projectRemaining(done, total, elapsed, pace);
  return left === null ? null : { done, at: now, left };
}

/** The seconds an anchor leaves at `now`, never below a few (the item under way is not done yet). */
export const leftAt = (anchor: EtaAnchor | null, now: number): number | null => (anchor ? Math.max(FEW_SECONDS, anchor.left - (now - anchor.at)) : null);

/** Progress against an expected duration: a fraction capped short of 1, and the seconds left (null once overdue). */
export function estimate(elapsed: number, expected: number | null): { fraction: number | null; remaining: number | null } {
  if (expected === null || expected <= 0) return { fraction: null, remaining: null };
  const left = expected - elapsed;
  return { fraction: Math.min(CAP, Math.max(0, elapsed / expected)), remaining: left > 0 ? left : null };
}

/** "about 4 min left", "about 20 s left", "a few seconds left". */
export function fmtRemaining(seconds: number): string {
  if (seconds < 5) return "a few seconds left";
  if (seconds < 60) return `about ${Math.round(seconds / 5) * 5 || 5} s left`;
  const min = Math.round(seconds / 60);
  if (min < 60) return `about ${min} min left`;
  const h = Math.floor(min / 60);
  return `about ${h} h ${String(min % 60).padStart(2, "0")} min left`;
}

type Memory = Record<string, number[]>;

function readMemory(storage: Storage | undefined): Memory {
  try {
    const raw = storage?.getItem(STORE);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Memory) : {};
  } catch {
    return {}; // unreadable or corrupt: estimates just start again
  }
}

/** Remember that work of kind `key` took `seconds` (or, for rates, `value` per unit). */
export function remember(key: string, value: number, storage: Storage | undefined = safeLocalStorage()): void {
  if (!Number.isFinite(value) || value <= 0) return;
  const memory = readMemory(storage);
  const next = { ...memory, [key]: [value, ...(memory[key] ?? [])].slice(0, 5) };
  const keys = Object.keys(next);
  const trimmed = keys.length > KEEP ? Object.fromEntries(keys.slice(keys.length - KEEP).map((k) => [k, next[k]!])) : next;
  try {
    storage?.setItem(STORE, JSON.stringify(trimmed));
  } catch {
    /* storage full or blocked: this estimate is not remembered */
  }
}

/** The typical (median) remembered value for `key`, or null when there is none yet. */
export function recall(key: string, storage: Storage | undefined = safeLocalStorage()): number | null {
  const values = (readMemory(storage)[key] ?? []).filter((v) => Number.isFinite(v) && v > 0);
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}
