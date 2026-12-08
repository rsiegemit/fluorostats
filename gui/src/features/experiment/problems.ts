// The server's manifest problems, pinned to the condition or stack they name and
// reworded for a biologist. Unknown messages pass through unchanged.

import { basename } from "@/lib/format";
import { windowProblem } from "@/lib/windows";
import { type Draft, stackLabel } from "./model";

export interface MappedProblem {
  text: string;
  /** The condition the problem is about, when it names one (the first, if several share the name). */
  conditionId: string | null;
  /** Every condition it is about (two conditions can share a name). */
  conditionIds: string[];
  /** The stacks it is about (by draft id). */
  stackIds: string[];
  /** True when it is about the condition's blank. */
  blank: boolean;
}

const GROUP_PREFIX = /^group '((?:[^']|'(?!:))*)': /;

export function mapProblem(raw: string, draft: Draft): MappedProblem {
  const out: MappedProblem = { text: raw, conditionId: null, conditionIds: [], stackIds: [], blank: false };
  let rest = raw;

  const prefixed = GROUP_PREFIX.exec(raw);
  const named =
    prefixed?.[1] ??
    /^group '(.*)' has no stacks$/.exec(raw)?.[1] ??
    /^group name '(.*)' is used by more than one group/.exec(raw)?.[1];
  const index = /^group (\d+) has no 'name'/.exec(raw)?.[1];
  const matches =
    named !== undefined ? draft.conditions.filter((c) => c.name === named) : index !== undefined ? draft.conditions.slice(Number(index), Number(index) + 1) : [];
  const condition = matches[0];
  out.conditionIds = matches.map((c) => c.id);
  if (condition) out.conditionId = condition.id;
  if (prefixed) rest = raw.slice(prefixed[0].length);

  let m: RegExpExecArray | null;
  if ((m = /^stack (.+) does not exist$/.exec(rest))) {
    const path = m[1]!;
    if (condition) out.stackIds = condition.stacks.filter((s) => s.path === path).map((s) => s.id);
    out.text = `${basename(path)} was not found. It may have been moved or renamed; remove it and add it again.`;
  } else if ((m = /^background (.+) does not exist$/.exec(rest))) {
    out.blank = true;
    out.text = `The blank ${basename(m[1]!)} was not found. Choose the blank again.`;
  } else if ((m = /^stack label '(.*)' is used by more than one stack/.exec(rest))) {
    const label = m[1]!;
    if (condition) out.stackIds = condition.stacks.filter((s) => stackLabel(condition, s) === label).map((s) => s.id);
    out.text = `Two samples are labelled “${label}”. Give each a different label.`;
  } else if ((m = /^stack '(.*)' (.+)$/.exec(rest))) {
    const label = m[1]!;
    if (condition) out.stackIds = condition.stacks.filter((s) => stackLabel(condition, s) === label).map((s) => s.id);
    out.text = `${label}: ${m[2]}`;
  } else if (/^group '.*' has no stacks$/.test(raw)) {
    out.text = "No samples yet. Add stacks to this condition or remove it.";
  } else if ((m = /^group name '(.*)' is used by more than one group/.exec(raw))) {
    out.text = `More than one condition is called “${m[1]}”. Give each a different name.`;
  } else if (/^group \d+ has no 'name'/.test(raw)) {
    out.text = "This condition needs a name.";
  } else if (/^manifest needs a non-empty 'groups' list/.test(raw)) {
    out.text = "Add at least one condition with stacks.";
  } else if (windowProblem(raw)) {
    out.text = windowProblem(raw)!;
  } else if (prefixed) {
    out.text = rest.charAt(0).toUpperCase() + rest.slice(1);
  }
  return out;
}

export const mapProblems = (problems: string[], draft: Draft) => problems.map((p) => mapProblem(p, draft));

/** Problems the page can state before asking the server (no stacks, empty names). */
export function localProblems(draft: Draft): string[] {
  if (!draft.conditions.length) return ["manifest needs a non-empty 'groups' list (at least one group with stacks), got []"];
  return draft.conditions.flatMap((c, i) => (c.name.trim() ? [] : [`group ${i} has no 'name'`]));
}
