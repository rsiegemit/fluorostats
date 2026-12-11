import { useFiles } from "@/api/hooks";
import { Field, Select, Skeleton } from "@/components";
import { dirname } from "@/lib/format";
import { FOLDER_UNLISTED } from "@/features/library/libraryModel";
import { blankCandidates } from "./blank";
import s from "./AnalyzePanel.module.css";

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
  const candidates = files.data ? blankCandidates(files.data.entries, stackPath) : [];
  const help = blankHelp(!!value, dye);
  return (
    <Field label="Blank" help={files.isError ? `${FOLDER_UNLISTED}, so no blank can be chosen. Check that it is still there.` : help} htmlFor="analyze-blank">
      {files.isPending ? (
        <Skeleton width={150} height={28} />
      ) : (
        <Select quiet id="analyze-blank" className={s.blankSelect} value={value ?? NONE} onChange={(e) => onChange(e.target.value === NONE ? null : e.target.value)} disabled={files.isError}>
          <option value={NONE}>None</option>
          {candidates.map((c) => (
            <option key={c.path} value={c.path}>
              {c.name}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}
