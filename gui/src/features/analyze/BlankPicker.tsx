import { Field, Select, Skeleton } from "@/components";
import { FOLDER_UNLISTED } from "@/features/library/libraryModel";
import { blankGroups } from "./blank";
import { useBlankEntries } from "./useBlankEntries";
import s from "./AnalyzePanel.module.css";
import { PLACEHOLDER } from "@/features/results/chartMargins";

const NONE = "__none__";
/** The folder's blanks that go with the stack, averaged as a run averages them (the default for a depth run). */
const AVERAGED = "__averaged__";

/** What a blank is, in the words of the analysis: a no-dye stack for a dye's penetration (`dye`), else a no-signal
    (background) image. */
export function blankHelp(chosen: boolean, dye: boolean, averaged = 0): string {
  if (averaged > 1) return `The ${averaged} blanks that go with this stack, averaged slice by slice as a run averages them: their mean intensity is subtracted as background before measuring.`;
  const what = dye ? "The no-dye stack" : "The no-signal (background) image";
  const signal = dye ? "dye" : "signal";
  return chosen ? `${what}: its mean intensity is subtracted as background before measuring.` : `${what}. Without one, background light and detector offset count as ${signal}.`;
}

/** The blank from the open stack's folder; "None" analyses without one. `dye`: the analysis measures a dye. */
export function BlankPicker({ stackPath, value, onChange, dye = false, group = [], averaged = false }: { stackPath: string; value: string | null; onChange: (path: string | null | undefined) => void; dye?: boolean; group?: string[]; averaged?: boolean }) {
  const { files, entries } = useBlankEntries(stackPath);
  const { blanks, others } = entries ? blankGroups(entries, stackPath) : { blanks: [], others: [] };
  const option = (c: { path: string; name: string }) => (
    <option key={c.path} value={c.path}>
      {c.name}
    </option>
  );
  const help = blankHelp(!!value, dye, averaged ? group.length : 0);
  return (
    // the same row as the settings below it: its label over the menu in a box (never label-left with the value inline)
    <div className={s.blankRow}>
    <Field label="Blank" inline={false} help={files.isError ? `${FOLDER_UNLISTED}, so no blank can be chosen. Check that it is still there.` : help} htmlFor="analyze-blank">
      {files.isPending ? (
        <Skeleton height={PLACEHOLDER.blankPicker.h} />
      ) : (
        <Select id="analyze-blank" value={averaged ? AVERAGED : (value ?? NONE)} onChange={(e) => onChange(e.target.value === NONE ? null : e.target.value === AVERAGED ? undefined : e.target.value)} disabled={files.isError}>
          <option value={NONE}>None</option>
          {group.length > 1 && <option value={AVERAGED}>{`The ${group.length} blanks, averaged`}</option>}
          {/* the stacks named as blanks first, each kind under its own heading, as the Explore rail heads them */}
          {blanks.length > 0 && <optgroup label="Blanks">{blanks.map(option)}</optgroup>}
          {others.length > 0 && <optgroup label={blanks.length > 0 ? "Other stacks" : "Stacks in this folder"}>{others.map(option)}</optgroup>}
        </Select>
      )}
    </Field>
    </div>
  );
}
