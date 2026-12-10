// Checks on the stacks of an experiment that need each stack's metadata: a blank imaged with
// another number of slices than the stacks it is subtracted from.

export interface ConditionSlices {
  name: string;
  /** The slice count of each of its stacks read so far. */
  slices: readonly number[];
  blanks: readonly { name: string; slices: number }[];
}

/** The slice count most of the stacks have. */
function usual(xs: readonly number[]): number {
  const counts = new Map<number, number>();
  for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]![0];
}

/** A sentence per blank whose slice count is not its condition's stacks' (a 30-slice blank for 100-slice stacks). */
export function blankSliceNotes(conditions: readonly ConditionSlices[]): string[] {
  return conditions.flatMap((c) => {
    if (!c.slices.length) return [];
    const n = usual(c.slices);
    return c.blanks
      .filter((b) => b.slices !== n)
      .map((b) => `The blank ${b.name} of ${c.name} has ${b.slices} slices; its stacks have ${n}. Choose a blank imaged like its stacks.`);
  });
}
