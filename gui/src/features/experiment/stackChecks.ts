// Checks on the stacks of an experiment that need each stack's metadata: a blank that ends
// above some of its condition's stacks, or that was imaged at another (Y, X) size. Each is
// what the depth run itself warns about; neither holds the run back.

/** What the metadata says of one stack or blank. */
export interface Imaged {
  name: string;
  slices: number;
  /** The z-step (µm). */
  zStep: number;
  /** (Y, X) pixels. */
  yx: readonly [number, number];
}

export interface ConditionStacks {
  name: string;
  /** Each of its stacks read so far; extra fields are `aux`. */
  stacks: readonly (Imaged & { role: "primary" | "aux" })[];
  blanks: readonly Imaged[];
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

/** "its 2 primaries (100 slices) and its 3 extra fields (30 slices)": the stacks by role, each with what `what` says of them. */
function byRole(stacks: ConditionStacks["stacks"], what: (s: Imaged) => string): string {
  const parts = (["primary", "aux"] as const).flatMap((role) => {
    const of = stacks.filter((s) => s.role === role);
    if (!of.length) return [];
    const noun = role === "primary" ? (of.length === 1 ? "primary" : "primaries") : of.length === 1 ? "extra field" : "extra fields";
    return [`its ${of.length === 1 ? "" : `${of.length} `}${noun} (${usual(of.map(what))})`];
  });
  return parts.join(" and ");
}

/** A sentence per blank whose last slice is above some of its condition's stacks' (the run holds its last level below it). */
function shortNotes(c: ConditionStacks): string[] {
  return c.blanks.flatMap((b) => {
    const deeper = c.stacks.filter((s) => reach(s) > reach(b));
    if (!deeper.length) return [];
    const of = byRole(deeper, (s) => `${s.slices} slices`);
    return [`The blank ${b.name} of ${c.name} has ${b.slices} slices, fewer than ${of}. Below its last slice, that slice's level will be subtracted; a blank imaged as deep as its stacks measures the background there.`];
  });
}

/** A sentence per blank imaged at another (Y, X) size than some of its condition's stacks (only its per-slice level is used). */
function sizeNotes(c: ConditionStacks): string[] {
  return c.blanks.flatMap((b) => {
    const other = c.stacks.filter((s) => s.yx[0] !== b.yx[0] || s.yx[1] !== b.yx[1]);
    if (!other.length) return [];
    const of = byRole(other, (s) => `${size(s.yx)} pixels`);
    return [`The blank ${b.name} of ${c.name} is ${size(b.yx)} pixels, unlike ${of}. Only its level in each slice is subtracted, so the run uses it and says so.`];
  });
}

/** What the depth run will say of each condition's blanks, a sentence each, before it runs. */
export function blankNotes(conditions: readonly ConditionStacks[]): string[] {
  return conditions.flatMap((c) => (c.stacks.length ? [...shortNotes(c), ...sizeNotes(c)] : []));
}
