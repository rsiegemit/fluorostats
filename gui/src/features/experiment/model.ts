// The experiment draft: conditions, their blanks and their stacks, and the pure
// reducer that edits it. Everything here is immutable and free of React.

import { SERIES_COUNT } from "@/lib/color";
import { basename } from "@/lib/format";

export type Role = "primary" | "aux";

export interface DraftStack {
  id: string;
  path: string;
  /** A label the user typed; null means "<condition> <file stem>". */
  label: string | null;
  role: Role;
  /** Why this stack looks like an extra field, until accepted or dismissed. */
  suggestion: string | null;
}

export interface Condition {
  id: string;
  name: string;
  /** Index into the condition series colours (0-based, --series-1 is 0). */
  color: number;
  blanks: string[];
  stacks: DraftStack[];
}

export interface Draft {
  conditions: Condition[];
  /** The data folder the experiment came from, when it came from one. */
  folder: string | null;
}

export const emptyDraft = (): Draft => ({ conditions: [], folder: null });

let seq = 0;
/** A unique id for a condition or stack within this page. */
export const newId = (prefix: string) => `${prefix}${(seq += 1)}`;

/** A file's name without its extension(s): "dextran 1.oib" → "dextran 1". */
export function stemOf(path: string): string {
  return basename(path).replace(/(\.ome)?\.[A-Za-z0-9]+$/, "");
}

/** The label a stack carries in the manifest and the results. */
export function stackLabel(condition: Condition, stack: DraftStack): string {
  return stack.label ?? `${condition.name} ${stemOf(stack.path)}`.trim();
}

/** The lowest series colour no condition uses yet. */
export function nextColor(conditions: Condition[]): number {
  const used = new Set(conditions.map((c) => c.color));
  for (let i = 0; i < SERIES_COUNT; i += 1) if (!used.has(i)) return i;
  return conditions.length % SERIES_COUNT;
}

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
  role: "primary",
  suggestion,
});

export type Action =
  | { type: "load"; draft: Draft }
  | { type: "addCondition"; name?: string }
  | { type: "renameCondition"; id: string; name: string }
  | { type: "removeCondition"; id: string }
  | { type: "moveCondition"; id: string; delta: -1 | 1 }
  | { type: "addStacks"; id: string; paths: string[] }
  | { type: "removeStack"; id: string; stackId: string }
  | { type: "setLabel"; id: string; stackId: string; label: string }
  | { type: "setRole"; id: string; stackId: string; role: Role }
  | { type: "dismissSuggestion"; id: string; stackId: string }
  | { type: "acceptSuggestions" }
  | { type: "addBlank"; id: string; path: string }
  | { type: "removeBlank"; id: string; path: string };

const mapCondition = (d: Draft, id: string, f: (c: Condition) => Condition): Draft => ({
  ...d,
  conditions: d.conditions.map((c) => (c.id === id ? f(c) : c)),
});

const mapStack = (d: Draft, id: string, stackId: string, f: (s: DraftStack) => DraftStack): Draft =>
  mapCondition(d, id, (c) => ({ ...c, stacks: c.stacks.map((s) => (s.id === stackId ? f(s) : s)) }));

export function reducer(d: Draft, a: Action): Draft {
  switch (a.type) {
    case "load":
      return a.draft;
    case "addCondition":
      return {
        ...d,
        conditions: [
          ...d.conditions,
          { id: newId("c"), name: a.name ?? freshName(d.conditions), color: nextColor(d.conditions), blanks: [], stacks: [] },
        ],
      };
    case "renameCondition":
      return mapCondition(d, a.id, (c) => ({ ...c, name: a.name }));
    case "removeCondition":
      return { ...d, conditions: d.conditions.filter((c) => c.id !== a.id) };
    case "moveCondition": {
      const i = d.conditions.findIndex((c) => c.id === a.id);
      const j = i + a.delta;
      if (i < 0 || j < 0 || j >= d.conditions.length) return d;
      const next = [...d.conditions];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return { ...d, conditions: next };
    }
    case "addStacks":
      return mapCondition(d, a.id, (c) => {
        const have = new Set(c.stacks.map((s) => s.path));
        const fresh = [...new Set(a.paths)].filter((p) => !have.has(p) && !c.blanks.includes(p));
        return { ...c, stacks: [...c.stacks, ...fresh.map((p) => makeStack(p))] };
      });
    case "removeStack":
      return mapCondition(d, a.id, (c) => ({ ...c, stacks: c.stacks.filter((s) => s.id !== a.stackId) }));
    case "setLabel":
      return mapStack(d, a.id, a.stackId, (s) => ({ ...s, label: a.label }));
    case "setRole":
      return mapStack(d, a.id, a.stackId, (s) => ({ ...s, role: a.role, suggestion: null }));
    case "dismissSuggestion":
      return mapStack(d, a.id, a.stackId, (s) => ({ ...s, suggestion: null }));
    case "acceptSuggestions":
      return {
        ...d,
        conditions: d.conditions.map((c) => ({
          ...c,
          stacks: c.stacks.map((s) => (s.suggestion ? { ...s, role: "aux" as const, suggestion: null } : s)),
        })),
      };
    case "addBlank":
      return mapCondition(d, a.id, (c) =>
        c.blanks.includes(a.path)
          ? c
          : { ...c, blanks: [...c.blanks, a.path], stacks: c.stacks.filter((s) => s.path !== a.path) },
      );
    case "removeBlank":
      return mapCondition(d, a.id, (c) => ({ ...c, blanks: c.blanks.filter((b) => b !== a.path) }));
  }
}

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
    samples: all.filter((s) => s.role === "primary").length,
    extras: all.filter((s) => s.role === "aux").length,
    blanks: d.conditions.reduce((n, c) => n + c.blanks.length, 0),
    suggestions: all.filter((s) => s.suggestion).length,
  };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What an analysis reads from the draft: blanks, and extra fields kept out of the statistics. */
export interface Uses {
  blanks: boolean;
  extras: boolean;
}

/** "12 samples in 4 conditions, 4 blanks, 2 extra fields". An analysis without extra
    fields counts every stack as a sample; one without blanks does not mention them. */
export function readiness(d: Draft, uses: Uses): string {
  const n = countDraft(d);
  const samples = uses.extras ? n.samples : n.samples + n.extras;
  const parts = [`${plural(samples, "sample")} in ${plural(n.conditions, "condition")}`];
  if (uses.blanks) parts.push(plural(n.blanks, "blank"));
  if (uses.extras && n.extras) parts.push(plural(n.extras, "extra field"));
  return parts.join(", ");
}

/** One condition's line: "3 samples, 1 extra, blank: control.oib". */
export function conditionSummary(c: Condition, uses: Uses): string {
  const samples = uses.extras ? c.stacks.filter((s) => s.role === "primary").length : c.stacks.length;
  const extras = c.stacks.length - samples;
  const parts = [plural(samples, "sample")];
  if (extras) parts.push(`${extras} extra`);
  if (uses.blanks) {
    if (!c.blanks.length) parts.push("no blank");
    else if (c.blanks.length === 1) parts.push(`blank: ${basename(c.blanks[0]!)}`);
    else parts.push(`${c.blanks.length} blanks`);
  }
  return parts.join(", ");
}
