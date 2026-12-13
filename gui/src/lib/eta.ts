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
/** Under this many seconds a countdown says "a few seconds left"; above it, it counts in steps of this many. */
const FEW_SECONDS = 5;
/** The least a countdown shows while work is under way: never 0, since the item under way is not done (well under FEW_SECONDS). */
const LEAST_LEFT = 1;
/** The seconds left of a run slower than its estimate said (`leftAt`): no number, as none is known until an item finishes. */
export const OVERDUE = -1;
/** What a run slower than its estimate says in place of a time. */
export const OVERDUE_TEXT = "longer than estimated";

/** What a projection of a run's items rests on besides its count: when the first item was seen
    finish (s into the run; null when it finished before anyone watched), the seconds per item
    earlier whole runs of the same work took on this computer (null before any), and how many
    items the run works on side by side (null when not known: one at a time). */
export interface Pace {
  firstAt: number | null;
  remembered: number | null;
  workers: number | null;
}
const NO_PACE: Pace = { firstAt: null, remembered: null, workers: null };

/**
 * Seconds the run's own items still take, from its finished items over the time so far. Items run
 * side by side (`workers` at once) finish together, so until a full set has finished, a set's worth
 * counts as under way (each unfinished one has taken as long as the run so far). It is never less
 * than the sets of items still to start take, each at least as long as the first item took, when
 * an item started as this one finished. Null before any item finished.
 */
function ownLeft(done: number, total: number, elapsed: number, pace: Pace): number | null {
  if (done === 0) return null;
  const side = Math.max(1, Math.min(pace.workers ?? 1, total));
  const rate = ((total - done) * elapsed) / Math.max(done, side);
  const starting = done <= total - side;
  const floor = starting && pace.firstAt !== null ? pace.firstAt * Math.ceil((total - done) / side) : 0;
  return Math.max(rate, floor);
}

/**
 * Seconds left once `done` of `total` items took `elapsed` s: the run's own projection, and no less
 * than an earlier whole run of the same work here says is left (that one includes the tables and
 * figures written after the last item); null with no basis for a number.
 */
export function projectRemaining(done: number, total: number | null, elapsed: number, pace: Pace = NO_PACE): number | null {
  if (total === null || done >= total || elapsed <= 0) return null;
  const own = ownLeft(done, total, elapsed, pace);
  const remembered = pace.remembered === null ? null : Math.max(0, pace.remembered * total - elapsed);
  if (own === null || remembered === null) return own ?? remembered;
  return Math.max(own, remembered);
}

/** A projection made when an item finished: `left` seconds, at time `at`, after `done` items; `last` when no item is
    left to start (the last ones are under way). */
export interface EtaAnchor {
  done: number;
  at: number;
  left: number;
  last?: boolean;
}

/**
 * The seconds an anchor leaves at `now`, never below a few (the item under way is not done yet), or `OVERDUE` once
 * the countdown ran out and the work is plainly slower than said: with items still to start as soon as it reaches a
 * few seconds (more must still run, so "a few seconds left" would hold for minutes and then grow back: r13 walk-1
 * M-e), with only the last under way (or a projection of a few seconds to begin with) a few seconds after it reached
 * none. A countdown grows back only from `OVERDUE`, which said why, never from "a few seconds left" held for long.
 */
export function leftAt(anchor: EtaAnchor | null, now: number): number | null {
  if (!anchor) return null;
  const left = anchor.left - (now - anchor.at);
  // a projection of a few seconds to begin with (quick items) may say so until it ran out
  const holds = anchor.last || anchor.left < FEW_SECONDS;
  return left < (holds ? -FEW_SECONDS : FEW_SECONDS) ? OVERDUE : Math.max(LEAST_LEFT, left);
}

/**
 * Seconds left, counting down between items rather than up: the projection is made once,
 * when an item finishes (`anchor` is renewed then), and only the time since then is taken
 * off it. It holds at a few seconds rather than reach 0 while an item is still under way.
 * A new projection never puts the time left back up while the countdown still runs (30 s,
 * then 45 s, read as going backwards: r10 walk-1 M7); once it ran out (the work is slower
 * than said), the new projection is taken as it is.
 */
export function countdown(anchor: EtaAnchor | null, done: number, total: number | null, elapsed: number, now: number, pace: Pace = NO_PACE): EtaAnchor | null {
  if (anchor && anchor.done === done) return anchor;
  const left = projectRemaining(done, total, elapsed, pace);
  if (left === null) return null;
  const running = leftAt(anchor, now);
  const last = total !== null && done >= total - Math.max(1, Math.min(pace.workers ?? 1, total));
  return { done, at: now, left: running !== null && running > LEAST_LEFT ? Math.min(left, running) : left, last };
}


/** Progress against an expected duration: a fraction capped short of 1, and the seconds left (null once overdue). */
export function estimate(elapsed: number, expected: number | null): { fraction: number | null; remaining: number | null } {
  if (expected === null || expected <= 0) return { fraction: null, remaining: null };
  const left = expected - elapsed;
  return { fraction: Math.min(CAP, Math.max(0, elapsed / expected)), remaining: left > 0 ? left : null };
}

/** "about 4 min left", "about 20 s left", "a few seconds left"; "longer than estimated" for `OVERDUE`. */
export function fmtRemaining(seconds: number): string {
  if (seconds < 0) return OVERDUE_TEXT;
  if (seconds < FEW_SECONDS) return "a few seconds left";
  if (seconds < 60) return `about ${Math.round(seconds / FEW_SECONDS) * FEW_SECONDS} s left`;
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
