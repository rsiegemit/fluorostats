import { useRoots } from "@/api/hooks";
import { useApp } from "@/app/store";
import { Dialog } from "@/components";
import { FolderPicker } from "@/features/library/FolderPicker";

/** Where "Open a table…" (File menu, ⌘K) opens: Results, with the table picker over it. */
export const OPEN_TABLE_ROUTE = "/results?table=1";

/** Results with the table at `path` open on its own page, in place of a run. */
export const tableHref = (path: string) => `/results?${new URLSearchParams({ tablePath: path })}`;

/**
 * "Open a table…": choose any CSV or TSV (a ground truth, a collaborator's sheet, a run's merged table);
 * it then opens on its own page, with what to run on it (compare groups, including two-factor and
 * stratified tests, plan, a figure, the agreement of two methods, a join).
 */
export function OpenTable({ onOpen, onClose }: { onOpen: (path: string) => void; onClose: () => void }) {
  const folder = useApp((st) => st.folderPath);
  const roots = useRoots().data;
  return (
    <Dialog wide title="Open a table" subtitle="A CSV with one row per sample: compare conditions, plan a sample size, make a figure, check two methods agree, or add another table's columns." onClose={onClose}>
      <FolderPicker title="Table" tall start={folder ?? roots?.start ?? roots?.roots[0] ?? null} mode={{ kind: "table", onPick: onOpen }} onCancel={onClose} />
    </Dialog>
  );
}
