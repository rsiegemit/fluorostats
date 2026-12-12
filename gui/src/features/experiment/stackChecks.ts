// Checks on the stacks of an experiment that need each stack's metadata: a blank that ends
// above some of its condition's stacks, or that was imaged at another (Y, X) size. Each is
// what the depth run itself warns about; neither holds the run back.

import { ROLE, type Role } from "@/api/types";
import { depthsAlike } from "@/features/results/board/findings";
import { fmtNumber } from "@/lib/format";

/** What the metadata says of one stack or blank. */
export interface Imaged {
  name: string;
  /** Its file, telling apart blanks of one name in several folders ("control.oib" in each condition). */
  path?: string;
  slices: number;
  /** The z-step (µm). */
  zStep: number;
  /** (Y, X) pixels. */
  yx: readonly [number, number];
}

export interface ConditionStacks {
  name: string;
  /** Each of its stacks read so far; extra fields are `aux`. */
  stacks: readonly (Imaged & { role: Role })[];
  blanks: readonly Imaged[];
}

/**
 * One kind of blank note: a sentence, and, when it stands for several blanks, the line of each
 * (shown on request). `info` when it is minor (a blank at most one slice short).
 */
export interface BlankNote {
  text: string;
  items: string[];
  tone: "warn" | "info";
  /** Blanks set aside that reach as deep as the stacks (`deeperBlanks`): one click takes them instead. */
  swap?: { blanks: Record<string, string[]>; names: string[] } | null;
  /** The note of blanks ending above their stacks. */
  short?: boolean;
  /** The control that opens `items`, saying what they are ("Show the 6 blanks in each condition"). */
  more?: string;
}

/** The depth (µm) of the last slice, as the run measures it. */
const reach = (s: Imaged) => (s.slices - 1) * s.zStep;

const size = ([y, x]: readonly [number, number]) => `${y} × ${x}`;

/** The value most of `xs` have. */
function usual(xs: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]![0];
}

/** "its 2 stacks (100 slices) and its 3 extra fields (30 slices)": the stacks by role, each with what `what` says of them. */
function byRole(stacks: ConditionStacks["stacks"], what: (s: Imaged) => string): string {
  const parts = ([ROLE.primary, ROLE.aux] as const).flatMap((role) => {
    const of = stacks.filter((s) => s.role === role);
    if (!of.length) return [];
    const noun = role === ROLE.primary ? (of.length === 1 ? "stack" : "stacks") : of.length === 1 ? "extra field" : "extra fields";
    return [`its ${of.length === 1 ? "" : `${of.length} `}${noun} (${usual(of.map(what))})`];
  });
  return parts.join(" and ");
}

/** A blank and the stacks of its condition it says something of. */
interface Hit {
  blank: Imaged;
  condition: string;
  stacks: ConditionStacks["stacks"];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** The distinct blanks and stacks the hits name (a blank shared by conditions counts once). */
const blanksOf = (hits: readonly Hit[]) => new Set(hits.map((h) => h.blank.path ?? h.blank.name)).size;
const stacksOf = (hits: readonly Hit[]) => new Set(hits.flatMap((h) => h.stacks.map((s) => `${h.condition}\n${s.name}`))).size;
const conditionsOf = (hits: readonly Hit[]) => new Set(hits.map((h) => h.condition)).size;
/** Whether the hits' blanks are shared by several conditions (one blank named once per condition). */
const shared = (hits: readonly Hit[]) => hits.length > blanksOf(hits) && conditionsOf(hits) > 1;

/** "6 blanks, shared by 3 conditions, end" / "2 blanks end" (`verb`: singular, plural): blanks counted apart from the
    conditions sharing them, so a shared blank is never counted once per condition. */
function blanksSubject(hits: readonly Hit[], verb: [string, string], conditions: readonly ConditionStacks[]): string {
  const n = blanksOf(hits);
  // every condition that takes one of these blanks, not only those whose stacks the note is about
  const named = new Set(hits.map((h) => h.blank.path ?? h.blank.name));
  const sharing = conditions.filter((c) => c.blanks.some((b) => named.has(b.path ?? b.name))).length;
  return `${plural(n, "blank", "blanks")}${shared(hits) ? `, shared by ${sharing} conditions,` : ""} ${n === 1 ? verb[0] : verb[1]}`;
}
/** "of their condition", unless the blanks are shared (then each stack's condition goes without saying). */
const ofCondition = (hits: readonly Hit[]) => (shared(hits) ? "" : " of their condition");
/** "Show the 2 blanks"; blanks shared by conditions are listed once per condition: "Show the 6 blanks in each condition". */
const showBlanks = (hits: readonly Hit[]) => (shared(hits) ? `Show the ${plural(blanksOf(hits), "blank", "blanks")} in each condition` : `Show the ${plural(hits.length, "blank", "blanks")}`);

/** Whether a stack reaches deeper than a blank by more than the run's same-depth rule (one z-step or 1 %, `depthsAlike`). */
const deeper = (s: Imaged, blank: Imaged) => reach(s) > reach(blank) && !depthsAlike([[reach(s), s.zStep], [reach(blank), blank.zStep]]);

/** Blanks whose last slice is above some of their condition's stacks' (the run holds the last level below it), beyond
    the run's same-depth rule: one note. */
function shortNote(conditions: readonly ConditionStacks[]): BlankNote[] {
  const hits: Hit[] = conditions.flatMap((c) => c.blanks.flatMap((blank) => {
    const stacks = c.stacks.filter((s) => deeper(s, blank));
    return stacks.length ? [{ blank, condition: c.name, stacks }] : [];
  }));
  if (!hits.length) return [];
  const gap = Math.max(...hits.flatMap((h) => h.stacks.map((s) => reach(s) - reach(h.blank))));
  const steps = Math.max(...hits.flatMap((h) => h.stacks.map((s) => Math.round((reach(s) - reach(h.blank)) / h.blank.zStep))));
  // a blank one slice short barely matters: said, not warned
  const tone = steps <= 1 ? "info" : "warn";
  const line = (h: Hit) => `The blank ${h.blank.name} of ${h.condition} has ${h.blank.slices} slices, fewer than ${byRole(h.stacks, (s) => `${s.slices} slices`)}.`;
  const below = "Below its last slice, that slice's level will be subtracted; a blank imaged as deep as its stacks measures the background there.";
  if (hits.length === 1) return [{ text: `${line(hits[0]!)} ${below}`, items: [], tone, short: true }];
  const short = `by up to ${fmtNumber(gap, 1)} µm (${plural(steps, "slice", "slices")})`;
  return [{
    text: `${blanksSubject(hits, ["ends", "end"], conditions)} above ${plural(stacksOf(hits), "stack", "stacks")}${ofCondition(hits)}, ${short}. Below a blank's last slice, that slice's level will be subtracted; blanks imaged as deep as their stacks measure the background there.`,
    items: hits.map(line),
    more: showBlanks(hits),
    tone,
    short: true,
  }];
}

/** Blanks imaged at another (Y, X) size than some of their condition's stacks (only their per-slice level is used): one note. */
function sizeNote(conditions: readonly ConditionStacks[]): BlankNote[] {
  const hits: Hit[] = conditions.flatMap((c) => c.blanks.flatMap((blank) => {
    const stacks = c.stacks.filter((s) => s.yx[0] !== blank.yx[0] || s.yx[1] !== blank.yx[1]);
    return stacks.length ? [{ blank, condition: c.name, stacks }] : [];
  }));
  if (!hits.length) return [];
  const line = (h: Hit) => `The blank ${h.blank.name} of ${h.condition} is ${size(h.blank.yx)} pixels, unlike ${byRole(h.stacks, (s) => `${size(s.yx)} pixels`)}.`;
  if (hits.length === 1) return [{ text: `${line(hits[0]!)} Only its level in each slice is subtracted, so the run uses it and says so.`, items: [], tone: "warn" }];
  return [{
    text: `${blanksSubject(hits, ["was", "were"], conditions)} imaged at another size than ${plural(stacksOf(hits), "stack", "stacks")}${ofCondition(hits)}. Only a blank's level in each slice is subtracted, so the run uses them and says so.`,
    items: hits.map(line),
    more: showBlanks(hits),
    tone: "warn",
  }];
}

/** A condition's stacks and every blank it may take: its own and those it set aside. */
export interface BlankChoice {
  id: string;
  name: string;
  /** Its primary stacks, as read so far. */
  stacks: readonly Imaged[];
  blanks: readonly (Imaged & { path: string })[];
  setAside: readonly (Imaged & { path: string })[];
}

/**
 * For each condition whose blanks end above its primary stacks while blanks it set aside reach as deep as all of them,
 * at the same (Y, X) size: those blanks instead (by condition id), and their names; null when no condition has such.
 * A condition with a stack or blank not read yet is left as it is.
 */
export function deeperBlanks(conditions: readonly BlankChoice[]): { blanks: Record<string, string[]>; names: string[] } | null {
  const out: Record<string, string[]> = {};
  const names: string[] = [];
  for (const c of conditions) {
    if (!c.stacks.length || !c.setAside.length) continue;
    const deepest = Math.max(...c.stacks.map(reach));
    if (!c.blanks.some((b) => reach(b) < deepest)) continue;
    const sameField = (b: Imaged) => c.stacks.every((s) => s.yx[0] === b.yx[0] && s.yx[1] === b.yx[1]);
    const deep = c.setAside.filter((b) => reach(b) >= deepest && sameField(b));
    if (!deep.length) continue;
    out[c.id] = deep.map((b) => b.path);
    names.push(...deep.map((b) => b.name));
  }
  return names.length ? { blanks: out, names: [...new Set(names)] } : null;
}

/** What the depth run will say of the blanks, one note per kind (several blanks grouped), before it runs. */
export function blankNotes(conditions: readonly ConditionStacks[]): BlankNote[] {
  const read = conditions.filter((c) => c.stacks.length);
  return [...shortNote(read), ...sizeNote(read)];
}
