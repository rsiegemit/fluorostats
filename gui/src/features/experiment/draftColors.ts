// Each condition's colour as the board, Sweep, Trend and the run's figures draw it (`conditionColors`): the control
// in its grey (or the colour chosen for it), a dose or time series along the ramp in its order, else the categorical
// slots in run order. Keyed by condition id, so a colour follows its condition through a rename, move or removal.

import { conditionColors, CONTROL_SERIES } from "@/lib/color";
import type { Condition, Draft } from "./draft";
import { orderedSeries } from "@/lib/series";

/** Whether the user chose `c`'s colour: marked so, or a control given a colour other than its grey. */
export const colorChosen = (draft: { control: Draft["control"] }, c: Condition): boolean => !!c.colorChosen || (c.id === draft.control && c.color !== CONTROL_SERIES);

type Pick = (names: readonly string[], ordered: boolean, control: string | null) => string[];

/** The colours of the draft's conditions that hold stacks, by condition id, from `pick` (the screen's by default, or
    `conditionFigureColors` for a manifest); a control given its own colour keeps it (`own`, its series slot). */
export function draftColors(draft: Draft, pick: Pick = conditionColors, own: (series: number) => string = () => ""): Map<string, string> {
  const shown = draft.conditions.filter((c) => c.stacks.length > 0);
  const names = shown.map((c) => c.name.trim());
  const controlCondition = shown.find((c) => c.id === draft.control);
  const control = controlCondition?.name.trim() ?? null;
  const series = new Set(names).size === names.length ? orderedSeries(names, control) : null;
  // two conditions of one name are still two colours: the second is keyed apart
  const order = series ?? names.map((n, i) => (names.indexOf(n) === i ? n : `${n}\u0000${i}`));
  const hex = pick(order, !!series, control);
  return new Map(
    shown.map((c, i) => {
      const chosen = colorChosen(draft, c) ? own(c.color) : "";
      return [c.id, chosen || hex[series ? order.indexOf(c.name.trim()) : i] || ""];
    }),
  );
}
