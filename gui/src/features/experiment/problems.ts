// The server's manifest problems, pinned to the condition or stack they name and
// reworded for a biologist. Unknown messages pass through unchanged.

import { lastSeen, missingText, shownName } from "@/lib/missing";
import { listed } from "@/lib/format";
import { windowProblem } from "@/lib/windows";
import { sharedStems, stackLabel } from "./model";
import type { Draft } from "./draft";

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
  /** The files it says are missing (their full paths, for the tooltip), when that is what it is about. */
  missing?: string[];
  /** True when it is about stacks the server cannot read (`unreadable.ts`): Leave them out is its action. */
  unreadable?: boolean;
  /** Of those stacks, how many were read but cannot be measured (a 2D image, a flat stack). */
  unfit?: number;
  /** They are every stack of the condition: nothing in it can be measured, so removing it is the answer. */
  whole?: boolean;
  /** Files saved one file per channel (`channelFiles.ts`): for each channel, the stacks to leave out to measure the others. */
  channels?: { label: string; stackIds: string[] }[];
  /** They fail only because the condition's blank leaves no signal to normalise to: removing the blank is the answer. */
  blankless?: boolean;
}

const GROUP_PREFIX = /^group '((?:[^']|'(?!:))*)': /;

/** A condition's blank by its file, and by the condition when the problem names one. */
const blankOf = (condition: string | undefined, file: string) => (condition === undefined ? `The blank ${file}` : `The blank of “${condition}” (${file})`);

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
    named !== undefined ? draft.conditions.filter((c) => c.name.trim() === named) : index !== undefined ? draft.conditions.slice(Number(index), Number(index) + 1) : [];
  const condition = matches[0];
  out.conditionIds = matches.map((c) => c.id);
  if (condition) out.conditionId = condition.id;
  if (prefixed) rest = raw.slice(prefixed[0].length);

  let m: RegExpExecArray | null;
  if ((m = /^stack (.+) does not exist$/.exec(rest))) {
    const path = m[1]!;
    if (condition) out.stackIds = condition.stacks.filter((s) => s.path === path).map((s) => s.id);
    out.missing = [path];
    out.text = `${missingText(path)}. Remove it, or add it again from where it is now.`;
  } else if ((m = /^background (.+) does not exist$/.exec(rest))) {
    out.blank = true;
    out.missing = [m[1]!];
    out.text = `The blank ${missingText(m[1]!)}. Choose the blank again.`;
  } else if ((m = /^stack label '(.*)' is used by more than one stack/.exec(rest))) {
    const label = m[1]!;
    if (condition) out.stackIds = condition.stacks.filter((s) => stackLabel(condition, s, sharedStems(draft)) === label).map((s) => s.id);
    out.text = `Two samples are labelled “${label}”. Give each a different label.`;
  } else if ((m = /^stack '((?:[^']|'(?!:? ))*)':? (.+)$/.exec(rest))) {
    const label = m[1]!;
    if (condition) out.stackIds = condition.stacks.filter((s) => stackLabel(condition, s, sharedStems(draft)) === label).map((s) => s.id);
    out.text = `${label}: ${m[2]}`;
  } else if (/^group '.*' has no stacks$/.test(raw)) {
    out.text = "No stacks yet. Add stacks to this condition or remove it.";
  } else if ((m = /^group name '(.*)' is used by more than one group/.exec(raw))) {
    out.text = `More than one condition is called “${m[1]}”. Give each a different name.`;
  } else if (/^group \d+ has no 'name'/.test(raw)) {
    out.text = "This condition needs a name.";
  } else if (/^manifest needs a non-empty 'groups' list/.test(raw)) {
    out.text = "Add at least one condition with stacks.";
  } else if ((m = /^blank (.+?): no slice has a mean > 0/.exec(rest))) {
    out.blank = true;
    out.text = `${blankOf(named, m[1]!)} is empty or all zero, so there is no background to subtract. Remove it to analyse the condition without a blank, or choose another.`;
  } else if ((m = /^blank (.+?): (.+?)(; remove it to analyse the condition without a blank, or choose another)?$/.exec(rest))) {
    out.blank = true;
    out.text = `${blankOf(named, m[1]!)} cannot be used: ${m[2]}. Remove it, or choose another.`;
  } else if (windowProblem(raw)) {
    out.text = windowProblem(raw)!;
  } else if (prefixed) {
    out.text = rest.charAt(0).toUpperCase() + rest.slice(1);
  }
  return out;
}

/**
 * Several missing files of one condition as one problem: "3 files are missing: c1, c2 and
 * blank (last seen in Gels › Control)", not a sentence each.
 */
function groupMissing(problems: MappedProblem[]): MappedProblem[] {
  const out: MappedProblem[] = [];
  for (const p of problems) {
    const same = p.missing && out.find((q) => q.missing && q.conditionIds.join() === p.conditionIds.join());
    if (!same) {
      out.push(p);
      continue;
    }
    const missing = [...same.missing!, ...p.missing!];
    // each file by its own folder: "Ctrl_1 and Ctrl_2 (last seen in Gels › Ctrl); blank (last seen in Gels › blanks)" (r35 synthetic N50)
    const named = [...new Set(missing.map(lastSeen))]
      .map((where) => `${listed(missing.filter((m) => lastSeen(m) === where).map(shownName))}${where ? ` (last seen in ${where})` : ""}`)
      .join("; ");
    out[out.indexOf(same)] = {
      ...same,
      stackIds: [...same.stackIds, ...p.stackIds],
      blank: same.blank || p.blank,
      missing,
      text: `${missing.length} files are missing: ${named}. Remove them, or add them again from where they are now.`,
    };
  }
  return out;
}

export const mapProblems = (problems: string[], draft: Draft) => groupMissing(problems.map((p) => mapProblem(p, draft)));

/** Problems the page can state before asking the server (no stacks, empty names). */
export function localProblems(draft: Draft): string[] {
  if (!draft.conditions.length) return ["manifest needs a non-empty 'groups' list (at least one group with stacks), got []"];
  return draft.conditions.flatMap((c, i) => (c.name.trim() ? [] : [`group ${i} has no 'name'`]));
}
