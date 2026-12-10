// Edits that act on several stacks at once, or move them: the bulk bar, drag
// reorder and its keyboard path, and choosing the control. Pure and immutable.

import { CONDITION_COLOURS, CONTROL_SERIES, seriesOf } from "@/lib/color";
import type { Condition, Draft, DraftStack, Role } from "./model";

export type StackAction =
  /** Put `stackIds` (in their on-screen order) into condition `to`, before its stack at `index` (at the end when past it). */
  | { type: "moveStacks"; stackIds: string[]; to: string; index: number }
  | { type: "setRoles"; stackIds: string[]; role: Role }
  | { type: "removeStacks"; stackIds: string[] }
  /** Make condition `id` the control (null: none), drawn in the control's grey. */
  | { type: "setControl"; id: string | null };

export const STACK_ACTIONS: ReadonlySet<string> = new Set<StackAction["type"]>(["moveStacks", "setRoles", "removeStacks", "setControl"]);

/** The condition colours other than the control's grey, in order. */
const COLORS = Array.from({ length: CONDITION_COLOURS }, (_, rank) => seriesOf(rank));

/** The colour of the `rank`-th condition that is not the control: never the grey; past the colours, a colour again with another shape. */
export const colorAt = (rank: number) => seriesOf(rank);

/** The lowest condition colour no condition uses yet, never the control's grey. */
export function nextColor(conditions: Condition[]): number {
  const used = new Set(conditions.map((c) => c.color));
  return COLORS.find((i) => !used.has(i)) ?? colorAt(conditions.length);
}

/** Every stack of the draft in on-screen order, with the condition it is in. */
export const flatStacks = (d: Draft) => d.conditions.flatMap((c) => c.stacks.map((stack) => ({ condition: c, stack })));

function moveStacks(d: Draft, ids: string[], to: string, index: number): Draft {
  const moving = new Set(ids);
  const target = d.conditions.find((c) => c.id === to);
  if (!target || !moving.size) return d;
  const picked: DraftStack[] = flatStacks(d)
    .filter(({ stack }) => moving.has(stack.id))
    .map(({ stack }) => stack);
  // The slot counts only the target's stacks that stay, so a tile dropped beside itself does not move.
  const before = target.stacks.slice(0, Math.max(0, index)).filter((s) => !moving.has(s.id)).length;
  return {
    ...d,
    conditions: d.conditions.map((c) => {
      const kept = c.stacks.filter((s) => !moving.has(s.id));
      if (c.id === to) return { ...c, stacks: [...kept.slice(0, before), ...picked, ...kept.slice(before)] };
      return kept.length === c.stacks.length ? c : { ...c, stacks: kept };
    }),
  };
}

function mapStacks(d: Draft, ids: string[], f: (s: DraftStack) => DraftStack | null): Draft {
  const hit = new Set(ids);
  return {
    ...d,
    conditions: d.conditions.map((c) =>
      c.stacks.some((s) => hit.has(s.id)) ? { ...c, stacks: c.stacks.flatMap((s) => (hit.has(s.id) ? (f(s) ?? []) : [s])) } : c,
    ),
  };
}

function setControl(d: Draft, id: string | null): Draft {
  if (id !== null && !d.conditions.some((c) => c.id === id)) return d;
  const others = d.conditions.filter((c) => c.id !== d.control && c.id !== id);
  return {
    ...d,
    control: id,
    conditions: d.conditions.map((c) => {
      if (c.id === id) return { ...c, color: CONTROL_SERIES };
      // The old control leaves the grey for a colour of its own.
      if (c.id === d.control && c.color === CONTROL_SERIES) return { ...c, color: nextColor(others) };
      return c;
    }),
  };
}

export function editStacks(d: Draft, a: StackAction): Draft {
  switch (a.type) {
    case "moveStacks":
      return moveStacks(d, a.stackIds, a.to, a.index);
    case "setRoles":
      return mapStacks(d, a.stackIds, (s) => ({ ...s, role: a.role, suggestion: null }));
    case "removeStacks": {
      // the run records what was left out (`runNotes`)
      const gone = flatStacks(d).flatMap(({ stack }) => (a.stackIds.includes(stack.id) ? [stack.path] : []));
      return { ...mapStacks(d, a.stackIds, () => null), leftOut: [...(d.leftOut ?? []), ...gone] };
    }
    case "setControl":
      return setControl(d, a.id);
  }
}

/** Where a keyboard move (Alt + arrow) takes a stack: one step within its condition,
    or to the start of the next condition / the end of the previous one. Null at an edge. */
export function keyboardMove(d: Draft, stackId: string, key: string): StackAction | null {
  const ci = d.conditions.findIndex((c) => c.stacks.some((s) => s.id === stackId));
  if (ci < 0) return null;
  const c = d.conditions[ci]!;
  const si = c.stacks.findIndex((s) => s.id === stackId);
  const move = (to: Condition, index: number): StackAction => ({ type: "moveStacks", stackIds: [stackId], to: to.id, index });
  if (key === "ArrowLeft") return si > 0 ? move(c, si - 1) : null;
  if (key === "ArrowRight") return si < c.stacks.length - 1 ? move(c, si + 2) : null;
  const step = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0;
  const other = step ? d.conditions[ci + step] : undefined;
  if (!other) return null;
  return move(other, step > 0 ? 0 : other.stacks.length);
}
