import { useFiles } from "@/api/hooks";
import { Field, Select, Skeleton } from "@/components";
import { dirname } from "@/lib/format";
import { FOLDER_UNLISTED } from "@/features/library/libraryModel";
import { blankCandidates } from "./blank";
import s from "./AnalyzePanel.module.css";

const NONE = "__none__";

/** The blank (no-dye) stack from the open stack's folder; "None" analyses without one. */
export function BlankPicker({ stackPath, value, onChange }: { stackPath: string; value: string | null; onChange: (path: string | null) => void }) {
  const files = useFiles(dirname(stackPath));
  const candidates = files.data ? blankCandidates(files.data.entries, stackPath) : [];
  const help = value ? "The no-dye stack: its mean intensity is subtracted as background before measuring." : "The no-dye stack. Without one, background light and detector offset count as dye.";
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
