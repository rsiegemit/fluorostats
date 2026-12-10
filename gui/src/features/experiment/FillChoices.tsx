import type { NestMode } from "./fill";
import { fillChoices } from "./fillOptions";
import type { Nesting } from "./useSetupSources";
import row from "./ConditionRow.module.css";

/** The other ways to read the folder (`fillChoices`), as links after the fill's notes. */
export function FillChoices({ nesting, onFill }: { nesting: Nesting; onFill: (mode: NestMode) => void }) {
  return fillChoices(nesting).map((c) => (
    <span key={c.mode}>
      {" "}
      <button type="button" className={row.link} onClick={() => onFill(c.mode)}>
        {c.label}
      </button>
    </span>
  ));
}
