// The experiment draft: conditions, their blanks and their stacks, and the pure
// reducer that edits it. Everything here is immutable and free of React.

import { basename, fileStem } from "@/lib/format";
import { naturalCompare } from "@/features/library/libraryModel";
import { colorAt, editStacks, nextColor, STACK_ACTIONS, type StackAction } from "./stackEdits";
import { ROLE, type Role } from "@/api/types";

export { nextColor };

export type { Role };

/** What marking a stack as an extra field does, in one sentence (its tag's tooltip, the suggestion's answer). */
export const EXTRA_FIELD_MEANING = "An extra field is another view of a sample: it is measured and shown as a hollow dot, but left out of the means and tests.";

export interface DraftStack {
  id: string;
  path: string;
  /** A label the user typed; null means the default (`stackLabel`). */
  label: string | null;
  role: Role;
  /** Why this stack looks like an extra field, until accepted or dismissed. */
  suggestion: string | null;
  /** Named like a label image or mask (ground truth): Run asks whether to measure it. */
  labels?: boolean;
  /** One time point of a time-lapse file (counted from 0), measured as a sample of its own. */
  timePoint?: number;
}

export interface Condition {
  id: string;
  name: string;
  /** Index into the condition series colours (0-based, --c-1 is 0; CONTROL_SERIES is the control's grey). */
  color: number;
  blanks: string[];
  /** Blanks found for it but set aside (imaged unlike most of its stacks when it was filled): offered again when its stacks change. */
  setAside?: string[];
  stacks: DraftStack[];
}

export interface Draft {
  conditions: Condition[];
  /** The data folder the experiment came from, when it came from one. */
  folder: string | null;
  /** The id of the control condition (the reference the others are read against), or null. */
  control: string | null;
  /** The stacks the user left out of the run, by path, for the run's record. */
  leftOut?: string[];
  /** Each left-out stack as it was and the condition it came from, so Experiment keeps showing it and can put it back. */
  leftOutStacks?: LeftOutStack[];
  /** Why a left-out stack was left out, by path, when a step other than the user's own choice left it out ("could not be
      read: …", "no live or dead dye in its channel names"); one not named here the user left out. */
  leftOutWhy?: Record<string, string>;
}

export interface LeftOutStack {
  stack: DraftStack;
  /** The id of the condition it was in; null for a file set aside by the fill, which was in none. */
  from: string | null;
  /** That condition's name, to find it again when its id changed (a draft restored after a restart). */
  fromName?: string;
}

export const emptyDraft = (): Draft => ({ conditions: [], folder: null, control: null });

/** What a run records about its stacks beyond the manifest: possible extra fields still counted as samples (by label), the
    stacks left out (by path), and those of them left out because they cannot be read or measured (so the run's record
    says it is incomplete). */
export interface RunNotes {
  flagged: string[];
  left_out: string[];
  skipped: string[];
  /** Why each stack of `left_out` was left out, by path: the run's record says it. */
  left_out_why: Record<string, string>;
  /** The folder the experiment was filled from: the run's dataset, never one condition's folder (r15 Live/Dead R15-11). */
  dataset?: string;
}

/** Why a stack was left out when no step said otherwise: the user chose to. */
export const LEFT_OUT_BY_YOU = "left out by you";
/** Why a stack known to be unreadable or unmeasurable was left out, when the step that left it out gave no reason of its own. */
export const UNUSABLE_WHY = "could not be read or measured";

/** `unusable`: the stacks known to be unreadable or unmeasurable (`useSkipped`). */
export function runNotes(d: Draft, unusable: readonly string[] = []): RunNotes {
  const shared = sharedStems(d);
  const flagged = d.conditions.flatMap((c) => c.stacks.filter((s) => s.suggestion && s.role === ROLE.primary).map((s) => stackLabel(c, s, shared)));
  const left_out = [...(d.leftOut ?? [])];
  const why = (p: string) => d.leftOutWhy?.[p] ?? (unusable.includes(p) ? UNUSABLE_WHY : LEFT_OUT_BY_YOU);
  return { flagged, left_out, skipped: left_out.filter((p) => unusable.includes(p)), left_out_why: Object.fromEntries(left_out.map((p) => [p, why(p)])), ...(d.folder ? { dataset: d.folder } : {}) };
}

/** The draft with each time-lapse stack (`points`: its time points, by path) as one stack per time point, each a
    sample of its own ("A s1 t1", "A s1 t2"…); a stack already of one time point stays as it is. */
export function eachTimePoint(d: Draft, points: Readonly<Record<string, number>>): Draft {
  const split = (st: DraftStack): DraftStack[] =>
    st.timePoint === undefined && (points[st.path] ?? 1) > 1 ? Array.from({ length: points[st.path]! }, (_, t) => ({ ...st, id: newId("s"), timePoint: t })) : [st];
  return { ...d, conditions: d.conditions.map((c) => ({ ...c, stacks: c.stacks.flatMap(split) })) };
}

/**
 * The draft with time as the condition: each condition's time-lapse stacks (`points`: their time points, by path) become
 * one condition per time point ("t1", "t2"…; "A t1" when several conditions hold time-lapses), each holding every file at
 * that time point under the label it had, so a file is one sample in each time point's condition. Other stacks stay
 * where they were; a condition left with none goes, and the control with it.
 */
export function timeAsCondition(d: Draft, points: Readonly<Record<string, number>>): Draft {
  const lapse = (st: DraftStack) => st.timePoint === undefined && (points[st.path] ?? 1) > 1;
  const several = d.conditions.filter((c) => c.stacks.some(lapse)).length > 1;
  const shared = sharedStems(d);
  const out: Condition[] = [];
  for (const c of d.conditions) {
    const lapses = c.stacks.filter(lapse);
    const kept = c.stacks.filter((st) => !lapse(st));
    if (kept.length || !lapses.length) out.push({ ...c, stacks: kept });
    const n = Math.max(0, ...lapses.map((st) => points[st.path]!));
    for (let t = 0; t < n; t += 1) {
      const stacks = lapses.filter((st) => points[st.path]! > t).map((st) => ({ ...st, id: newId("s"), timePoint: t, label: stackLabel(c, st, shared) }));
      out.push({ id: newId("c"), name: several ? `${c.name} t${t + 1}` : `t${t + 1}`, color: colorAt(out.length), blanks: [...c.blanks], stacks });
    }
  }
  const control = out.some((c) => c.id === d.control) ? d.control : null;
  return { ...d, conditions: out, control };
}

let seq = 0;
/** A unique id for a condition or stack within this page. */
export const newId = (prefix: string) => `${prefix}${(seq += 1)}`;

/** A stem as a case- and normalisation-blind disk compares it. */
const foldStem = (stem: string) => stem.normalize("NFC").toLowerCase();

/** The file stems (folded: `foldStem`) that more than one file in the draft carries: a stack with one of them needs its
    condition in its label to stay unique, also as a file name on a case-blind disk. */
export function sharedStems(d: Draft): Set<string> {
  const paths = new Map<string, Set<string>>();
  for (const st of d.conditions.flatMap((c) => c.stacks)) {
    const stem = foldStem(fileStem(basename(st.path)));
    paths.set(stem, (paths.get(stem) ?? new Set()).add(st.path));
  }
  return new Set([...paths].filter(([, p]) => p.size > 1).map(([stem]) => stem));
}

/** The label a stack carries in the manifest and the results, one rule for every stack of a run: its file stem when no
    two files in the run share one (`shared`: `sharedStems`), else its condition and stem, for every stack alike, never
    some with their condition and some without (r14 walk-1 L-7); the condition once when the file is already named
    after it ("Gelatin 1 day (1)", "4h_2"). */
export function stackLabel(condition: Condition, stack: DraftStack, shared: ReadonlySet<string>): string {
  if (stack.label) return stack.label;
  if (stack.timePoint !== undefined) return `${stackLabel(condition, { ...stack, timePoint: undefined }, shared)} t${stack.timePoint + 1}`;
  const stem = fileStem(basename(stack.path));
  if (shared.size === 0) return stem;
  const name = condition.name.trim().toLowerCase();
  // named after it: the condition, then a break ("4h_2", "Gelatin 1 day (1)"), not a longer word ("a1" in "A")
  const rest = stem.slice(name.length);
  const named = name !== "" && rest !== "" && stem.toLowerCase().startsWith(name) && !/^[\p{L}\p{N}]/u.test(rest);
  return named ? stem : `${condition.name} ${stem}`.trim();
}

/** The name a stack shows beside its condition: its own label, or just its file's stem. */
export const stackName = (stack: DraftStack) => stack.label ?? fileStem(basename(stack.path));

/** A condition name not used yet ("Condition 3"). */
export function freshName(conditions: Condition[]): string {
  const names = new Set(conditions.map((c) => c.name));
  let n = conditions.length + 1;
  while (names.has(`Condition ${n}`)) n += 1;
  return `Condition ${n}`;
}

export const makeStack = (path: string, suggestion: string | null = null): DraftStack => ({
  id: newId("s"),
  path,
  label: null,
  role: ROLE.primary,
  suggestion,
});

type DraftAction =
  | { type: "load"; draft: Draft }
  /** Put a left-out stack back in the condition it came from (the first condition when that one is gone). */
  | { type: "restoreStack"; path: string; into?: string }
  | { type: "addCondition"; name?: string }
  | { type: "renameCondition"; id: string; name: string }
  | { type: "setColor"; id: string; color: number }
  | { type: "removeCondition"; id: string }
  | { type: "moveCondition"; id: string; delta: -1 | 1 }
  /** Dragged by its grip: to before the condition at `index` (past the last, to the end). */
  | { type: "placeCondition"; id: string; index: number }
  | { type: "addStacks"; id: string; paths: string[] }
  | { type: "removeStack"; id: string; stackId: string }
  | { type: "setLabel"; id: string; stackId: string; label: string }
  | { type: "setRole"; id: string; stackId: string; role: Role }
  | { type: "dismissSuggestion"; id: string; stackId: string }
  | { type: "acceptSuggestions" }
  | { type: "addBlank"; id: string; path: string }
  /** Give every condition this condition's blanks. */
  | { type: "blanksToAll"; id: string }
  | { type: "removeBlank"; id: string; path: string }
  /** These stacks become their own condition's blanks (the answer to Run's question about files that look like blanks). */
  | { type: "stacksToBlanks"; paths: string[] }
  /** Each condition named (by id) takes these blanks instead of its own, which are set aside. */
  | { type: "useBlanks"; blanks: Record<string, string[]> }
  | { type: "eachTimePoint"; points: Record<string, number> }
  | { type: "timeAsCondition"; points: Record<string, number> };

export type Action = DraftAction | StackAction;

const mapCondition = (d: Draft, id: string, f: (c: Condition) => Condition): Draft => ({
  ...d,
  conditions: d.conditions.map((c) => (c.id === id ? f(c) : c)),
});

const mapStack = (d: Draft, id: string, stackId: string, f: (s: DraftStack) => DraftStack): Draft =>
  mapCondition(d, id, (c) => ({ ...c, stacks: c.stacks.map((s) => (s.id === stackId ? f(s) : s)) }));

const isStackAction = (a: Action): a is StackAction => STACK_ACTIONS.has(a.type);

function moveCondition(d: Draft, id: string, delta: -1 | 1): Draft {
  const i = d.conditions.findIndex((c) => c.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= d.conditions.length) return d;
  const next = [...d.conditions];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return { ...d, conditions: next };
}

function placeCondition(d: Draft, id: string, index: number): Draft {
  const i = d.conditions.findIndex((c) => c.id === id);
  if (i < 0) return d;
  const rest = d.conditions.filter((c) => c.id !== id);
  const at = Math.max(0, Math.min(rest.length, index > i ? index - 1 : index));
  return at === i ? d : { ...d, conditions: [...rest.slice(0, at), d.conditions[i]!, ...rest.slice(at)] };
}

function addStacks(c: Condition, paths: string[]): Condition {
  const have = new Set(c.stacks.map((s) => s.path));
  const fresh = [...new Set(paths)].filter((p) => !have.has(p) && !c.blanks.includes(p));
  return { ...c, stacks: [...c.stacks, ...fresh.map((p) => makeStack(p))] };
}

const addBlank = (c: Condition, path: string): Condition =>
  c.blanks.includes(path) ? c : { ...c, blanks: [...c.blanks, path], stacks: c.stacks.filter((s) => s.path !== path) };

/** `c` with `blanks` as its blanks, the ones it had set aside (offered back the same way). */
function useBlanks(c: Condition, blanks: string[]): Condition {
  const aside = [...(c.setAside ?? []), ...c.blanks].filter((b) => !blanks.includes(b));
  return { ...c, blanks: [...blanks], setAside: [...new Set(aside)] };
}

/** Every blank of the experiment, in condition order, each once (those set aside too): what each condition may choose from. */
export const experimentBlanks = (d: Draft): string[] => [...new Set(d.conditions.flatMap((c) => [...c.blanks, ...(c.setAside ?? [])]))];

/** The blanks every condition shares (none when they differ, or there are no conditions). */
function sharedBlanks(d: Draft): string[] {
  const [first, ...rest] = d.conditions;
  const key = (c: Condition) => [...c.blanks].sort().join("\n");
  return first && rest.every((c) => key(c) === key(first)) ? [...first.blanks] : [];
}

const acceptSuggestions = (d: Draft): Draft => ({
  ...d,
  conditions: d.conditions.map((c) => ({
    ...c,
    stacks: c.stacks.map((s) => (s.suggestion ? { ...s, role: ROLE.aux, suggestion: null } : s)),
  })),
});

/** What marking every suggested extra field leaves each condition that has one: "4 h with 1 sample", and whether any keeps fewer than three. */
export function afterMarking(d: Draft, blankNamed: readonly string[] = []): { left: string[]; thin: boolean } {
  // a file named like a blank, its question still to come, is never counted as a sample here (r14 walk-1 M-j)
  const asked = new Set(blankNamed);
  const affected = d.conditions.filter((c) => c.stacks.some((s) => s.suggestion));
  const kept = affected.map((c) => c.stacks.filter((s) => s.role === ROLE.primary && !s.suggestion && !asked.has(s.path)).length);
  return { left: affected.map((c, i) => `${c.name} with ${count(kept[i]!, "sample")}`), thin: kept.some((n) => n < 3) };
}

/** The condition a left-out stack came from: by its id, else by its name; null when neither is there (or it was in none). */
export function leftOutHome(d: Draft, kept: LeftOutStack): Condition | null {
  if (kept.from === null) return null;
  const name = kept.fromName?.trim();
  return d.conditions.find((c) => c.id === kept.from) ?? (name ? d.conditions.find((c) => c.name.trim() === name) : undefined) ?? null;
}

/** `stacks` with `stack` before the first whose file name comes after its own ("s2" before "s10"), else last. */
function inNaturalPlace(stacks: readonly DraftStack[], stack: DraftStack): DraftStack[] {
  const name = fileStem(basename(stack.path));
  const at = stacks.findIndex((st) => naturalCompare(fileStem(basename(st.path)), name) > 0);
  return at < 0 ? [...stacks, stack] : [...stacks.slice(0, at), stack, ...stacks.slice(at)];
}

/** A left-out stack back where it was, or in the condition `intoId` names (`restoreStack`), no longer recorded as left
    out; nothing moves when it has no condition to go to. */
function restoreStack(d: Draft, path: string, intoId?: string): Draft {
  const kept = (d.leftOutStacks ?? []).find((x) => x.stack.path === path);
  const into = kept && (intoId ? d.conditions.find((c) => c.id === intoId) : leftOutHome(d, kept));
  if (!kept || !into) return d;
  const rest = { leftOut: (d.leftOut ?? []).filter((p) => p !== path), leftOutStacks: (d.leftOutStacks ?? []).filter((x) => x !== kept) };
  // a fresh id: a restored draft's stacks were numbered again, and one may carry the id this stack had
  const stack = { ...kept.stack, id: newId("s") };
  return { ...mapCondition(d, into.id, (c) => ({ ...c, stacks: inNaturalPlace(c.stacks, stack) })), ...rest };
}

function conditionEdit(d: Draft, a: DraftAction): Draft {
  switch (a.type) {
    case "load":
      return a.draft;
    case "restoreStack":
      return restoreStack(d, a.path, a.into);
    case "addCondition": {
      const c = { id: newId("c"), name: a.name ?? freshName(d.conditions), color: nextColor(d.conditions), blanks: sharedBlanks(d), stacks: [] };
      return { ...d, conditions: [...d.conditions, c] };
    }
    case "renameCondition":
      return mapCondition(d, a.id, (c) => ({ ...c, name: a.name }));
    case "setColor":
      return mapCondition(d, a.id, (c) => ({ ...c, color: a.color }));
    case "removeCondition":
      return { ...d, control: d.control === a.id ? null : d.control, conditions: d.conditions.filter((c) => c.id !== a.id) };
    case "moveCondition":
      return moveCondition(d, a.id, a.delta);
    case "placeCondition":
      return placeCondition(d, a.id, a.index);
    case "addStacks":
      return mapCondition(d, a.id, (c) => addStacks(c, a.paths));
    case "addBlank":
      return mapCondition(d, a.id, (c) => addBlank(c, a.path));
    case "blanksToAll": {
      const from = d.conditions.find((c) => c.id === a.id);
      return from ? { ...d, conditions: d.conditions.map((c) => from.blanks.reduce(addBlank, { ...c, blanks: [] })) } : d;
    }
    case "removeBlank":
      return mapCondition(d, a.id, (c) => ({ ...c, blanks: c.blanks.filter((b) => b !== a.path) }));
    case "stacksToBlanks":
      return { ...d, conditions: d.conditions.map((c) => c.stacks.filter((s) => a.paths.includes(s.path)).reduce((acc, s) => addBlank(acc, s.path), c)) };
    case "useBlanks":
      return { ...d, conditions: d.conditions.map((c) => (a.blanks[c.id] ? useBlanks(c, a.blanks[c.id]!) : c)) };
    case "acceptSuggestions":
      return acceptSuggestions(d);
    case "eachTimePoint":
      return eachTimePoint(d, a.points);
    case "timeAsCondition":
      return timeAsCondition(d, a.points);
    default:
      return stackEdit(d, a);
  }
}

function stackEdit(d: Draft, a: Extract<DraftAction, { stackId: string }>): Draft {
  switch (a.type) {
    case "removeStack":
      return mapCondition(d, a.id, (c) => ({ ...c, stacks: c.stacks.filter((s) => s.id !== a.stackId) }));
    case "setLabel":
      return mapStack(d, a.id, a.stackId, (s) => ({ ...s, label: a.label }));
    case "setRole":
      return mapStack(d, a.id, a.stackId, (s) => ({ ...s, role: a.role, suggestion: null }));
    case "dismissSuggestion":
      return mapStack(d, a.id, a.stackId, (s) => ({ ...s, suggestion: null }));
  }
}

/** The draft with each condition in its colour slot by run order, as Results and the run's figures
    draw it: the control keeps its own (the grey, or the colour chosen for it), every other condition
    takes the next colour in turn. Unchanged conditions keep their identity. */
export function inRunOrder(d: Draft): Draft {
  let rank = 0;
  const conditions = d.conditions.map((c) => {
    if (c.id === d.control) return c;
    const color = colorAt(rank++);
    return c.color === color ? c : { ...c, color };
  });
  return conditions.every((c, i) => c === d.conditions[i]) ? d : { ...d, conditions };
}

export const reducer = (d: Draft, a: Action): Draft => inRunOrder(isStackAction(a) ? editStacks(d, a) : conditionEdit(d, a));

export interface Counts {
  conditions: number;
  samples: number;
  extras: number;
  blanks: number;
  suggestions: number;
}

export function countDraft(d: Draft): Counts {
  const all = d.conditions.flatMap((c) => c.stacks);
  return {
    conditions: d.conditions.length,
    samples: all.filter((s) => s.role === ROLE.primary).length,
    extras: all.filter((s) => s.role === ROLE.aux).length,
    blanks: d.conditions.reduce((n, c) => n + c.blanks.length, 0),
    suggestions: all.filter((s) => s.suggestion).length,
  };
}

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
/** "3 stacks", "one extra field", "12 stacks": small counts of a second thing in words. */
export const count = (n: number, one: string, many = `${one}s`, words = false) =>
  `${words && n < WORDS.length ? WORDS[n] : n} ${n === 1 ? one : many}`;

/** What an analysis reads from the draft: blanks, and extra fields kept out of the statistics. */
export interface Uses {
  blanks: boolean;
  extras: boolean;
  /** What a sample is called (`sampleNoun`): "stack", or "image" for an analysis of single 2D images. */
  noun?: string;
}

/** "3 stacks", "3 stacks and an extra field", "3 stacks and 2 extra fields". Without
    extra fields in the analysis every stack counts as a stack. */
export function stacksSentence(stacks: DraftStack[], uses: Uses): string {
  // a file named like a label image is counted as one, never as a stack (r15 quant walk S6)
  const labels = stacks.filter((s) => s.labels).length;
  const rest = stacks.filter((s) => !s.labels);
  if (labels) return rest.length ? `${stacksSentence(rest, uses)} and ${count(labels, "label image")}` : count(labels, "label image");
  const extras = uses.extras ? stacks.filter((s) => s.role === ROLE.aux).length : 0;
  const main = count(stacks.length - extras, uses.noun ?? "stack");
  if (!extras) return main;
  const extra = extras === 1 ? "an extra field" : count(extras, "extra field", undefined, true);
  return stacks.length === extras ? `only ${extra}` : `${main} and ${extra}`;
}

/** One condition's line under its name: "The control, 3 stacks" or "3 stacks and an extra field". */
export function conditionSummary(c: Condition, isControl: boolean, uses: Uses): string {
  if (!c.stacks.length) return isControl ? `The control, no ${uses.noun ?? "stack"}s yet` : `No ${uses.noun ?? "stack"}s yet`;
  const line = stacksSentence(c.stacks, uses);
  return isControl ? `The control, ${line}` : line.charAt(0).toUpperCase() + line.slice(1);
}
