import { useEffect, useMemo } from "react";
import type { Command } from "./paletteCommands";
import { groupRanked, rank } from "./paletteModel";
import { optionId } from "./PaletteResults";

/**
 * What the palette lists for `query`, grouped, and the active option among
 * them; the active option is kept scrolled into view while the palette is open.
 */
export function usePaletteResults(commands: Command[], query: string, active: number, open: boolean, listId: string) {
  const groups = useMemo(() => groupRanked(rank(commands, query), query, 5), [commands, query]);
  const flat = useMemo(() => groups.flatMap((g) => g.entries), [groups]);
  const activeIndex = Math.min(active, flat.length - 1);
  const current = flat[activeIndex];

  useEffect(() => {
    if (!open || !current) return;
    document.getElementById(optionId(listId, activeIndex))?.scrollIntoView?.({ block: "nearest" });
  }, [open, current, activeIndex, listId]);

  return { groups, flat, activeIndex, current };
}
