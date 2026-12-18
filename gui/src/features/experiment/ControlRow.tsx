import { Field, Menu } from "@/components";
import { shownConditionNames } from "./naming";
import type { Experiment } from "./useExperiment";
import s from "./ExperimentWorkspace.module.css";

/** Which condition is the control: the others are read against it, and it is drawn in grey. It sits over the conditions, under
    the notes, where the sentence that asks for one ("Choose one under Control condition") is. */
export function ControlRow({ ex }: { ex: Experiment }) {
  const none = "";
  const { conditions, control } = ex.draft;
  // closed, the control shows as its header does: cut apart from the others, never two alike
  const at = conditions.findIndex((c) => c.id === control);
  const shown = at >= 0 && conditions[at]!.name ? shownConditionNames(conditions.map((c) => c.name))[at] : undefined;
  return (
    <div className={s.controlRow}>
      <Field label="Control condition" help="The condition the others are read against, such as Control, WT, vehicle or 0 nM (not the blank, which is a background image): each result gives its strongest test against it, Compare and Plan open on it, and it is drawn in grey.">
        <Menu
          label="Control"
          value={ex.draft.control ?? none}
          items={[{ value: none, label: "None" }, ...ex.draft.conditions.map((c) => ({ value: c.id, label: c.name || "Unnamed condition" }))]}
          onChange={(id) => ex.dispatch({ type: "setControl", id: id || null })}
          shown={shown}
        />
      </Field>
    </div>
  );
}
