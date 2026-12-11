import { useFiles } from "@/api/hooks";
import { Field, Select, Skeleton } from "@/components";
import { dirname } from "@/lib/format";
import { FOLDER_UNLISTED } from "@/features/library/libraryModel";
import { blankGroups } from "./blank";
import s from "./AnalyzePanel.module.css";
import { PLACEHOLDER } from "@/features/results/chartMargins";

const NONE = "__none__";

/** What a blank is, in the words of the analysis: a no-dye stack for a dye's penetration (`dye`), else a no-signal
    (background) image. */
export function blankHelp(chosen: boolean, dye: boolean): string {
  const what = dye ? "The no-dye stack" : "The no-signal (background) image";
  const signal = dye ? "dye" : "signal";
  return chosen ? `${what}: its mean intensity is subtracted as background before measuring.` : `${what}. Without one, background light and detector offset count as ${signal}.`;
}

/** The blank from the open stack's folder; "None" analyses without one. `dye`: the analysis measures a dye. */
export function BlankPicker({ stackPath, value, onChange, dye = false }: { stackPath: string; value: string | null; onChange: (path: string | null) => void; dye?: boolean }) {
  const files = useFiles(dirname(stackPath));
  const { blanks, others } = files.data ? blankGroups(files.data.entries, stackPath) : { blanks: [], others: [] };
  const option = (c: { path: string; name: string }) => (
    <option key={c.path} value={c.path}>
      {c.name}
    </option>
  );
  const help = blankHelp(!!value, dye);
  return (
    <Field label="Blank" help={files.isError ? `${FOLDER_UNLISTED}, so no blank can be chosen. Check that it is still there.` : help} htmlFor="analyze-blank">
      {files.isPending ? (
        <Skeleton width={PLACEHOLDER.blankPicker.w} height={PLACEHOLDER.blankPicker.h} />
      ) : (
        <Select quiet id="analyze-blank" className={s.blankSelect} value={value ?? NONE} onChange={(e) => onChange(e.target.value === NONE ? null : e.target.value)} disabled={files.isError}>
          <option value={NONE}>None</option>
          {/* the stacks named as blanks first, each kind under its own heading, as the Explore rail heads them */}
          {blanks.length > 0 && <optgroup label="Blanks">{blanks.map(option)}</optgroup>}
          {others.length > 0 && <optgroup label={blanks.length > 0 ? "Other stacks" : "Stacks in this folder"}>{others.map(option)}</optgroup>}
        </Select>
      )}
    </Field>
  );
}
