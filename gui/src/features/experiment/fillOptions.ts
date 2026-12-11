import { levelOf, type NestMode } from "./fill";
import type { Nesting } from "./useSetupSources";

/** The other ways the last fill could have read its folder: each deepest folder or each first folder a condition, the
    folders at a deeper level naming the conditions, or its sample sheet; one click each. */
export function fillChoices(nesting: Nesting): { mode: NestMode; label: string }[] {
  const { mode, levels, sheet } = nesting;
  const level = levelOf(mode);
  const out: { mode: NestMode; label: string }[] = [];
  if (mode === "split") out.push({ mode: "group", label: "Make one condition of each first folder instead" });
  if (mode === "group" || level !== null || mode === "sheet") out.push({ mode: "split", label: "Make each sub-folder a condition instead" });
  // the deeper levels (the first is "one condition of each first folder")
  (levels ?? []).forEach((names, i) => {
    if (i > 0 && i !== level && names.length >= 2) out.push({ mode: `level-${i}`, label: `Name the conditions by the folders like “${names[0]}”` });
  });
  if (sheet && mode !== "sheet") out.push({ mode: "sheet", label: `Fill from the sample sheet ${sheet}` });
  return out;
}
