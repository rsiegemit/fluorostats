import { useEffect, useMemo, useState } from "react";
import type { Command } from "./paletteCommands";
import { groupRanked, rank, type Group } from "./paletteModel";
import { optionId } from "./PaletteResults";

const NONE_WHOLE: ReadonlySet<string> = new Set();

/** The row closing a group cut short: "and 4 more in Stacks in Gel A", chosen to show the group whole. */
export const moreRow = (group: string, hidden: number, show: () => void): Command => ({
  id: `more:${group}`,
  group,
  title: `and ${hidden} more`,
  detail: `Show every match in ${group}`,
  icon: null,
  keepOpen: true,
  run: show,
});

/** Groups with each one cut short closed by its "and N more" row. */
export function withMoreRows(groups: Group<Command>[], show: (group: string) => void): Group<Command>[] {
  return groups.map((g) => (g.total > g.entries.length ? { ...g, entries: [...g.entries, { item: moreRow(g.name, g.total - g.entries.length, () => show(g.name)), match: { score: 0, indices: [] } }] } : g));
}

/**
 * What the palette lists for `query`, grouped, each group cut short closed by an "and N more" row that shows it whole,
 * and the active option among them; the active option is kept scrolled into view while the palette is open. A new
 * query cuts every group short again.
 */
export function usePaletteResults(commands: Command[], query: string, active: number, open: boolean, listId: string) {
  const [whole, setWhole] = useState<{ query: string; groups: ReadonlySet<string> }>({ query, groups: new Set() });
  const shownWhole = useMemo(() => (whole.query === query ? whole.groups : NONE_WHOLE), [whole, query]);
  const groups = useMemo(
    () => withMoreRows(groupRanked(rank(commands, query), query, 5, shownWhole), (g) => setWhole({ query, groups: new Set([...shownWhole, g]) })),
    [commands, query, shownWhole],
  );
  const flat = useMemo(() => groups.flatMap((g) => g.entries), [groups]);
  const activeIndex = Math.min(active, flat.length - 1);
  const current = flat[activeIndex];

  useEffect(() => {
    if (!open || !current) return;
    document.getElementById(optionId(listId, activeIndex))?.scrollIntoView?.({ block: "nearest" });
  }, [open, current, activeIndex, listId]);

  return { groups, flat, activeIndex, current };
}
