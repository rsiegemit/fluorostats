import { useState } from "react";
import { useRoots } from "@/api/hooks";
import { useApp } from "@/app/store";
import { Dialog } from "@/components";
import { FolderPicker } from "@/features/library/FolderPicker";
import { TableDialog } from "./TableActions";

/** Where "Open a table…" (File menu, ⌘K) opens: Results, with the table picker over it. */
export const OPEN_TABLE_ROUTE = "/results?table=1";

/**
 * "Open a table…": any CSV or TSV (a ground truth, a collaborator's sheet, a run's merged table),
 * then what to run on it (compare groups, including two-factor and stratified tests, plan,
 * a figure, the agreement of two methods, a join).
 */
export function OpenTable({ onClose }: { onClose: () => void }) {
  const [path, setPath] = useState<string | null>(null);
  const folder = useApp((st) => st.folderPath);
  const roots = useRoots().data;
  if (path) return <TableDialog path={path} onClose={onClose} />;
  return (
    <Dialog wide title="Open a table" subtitle="A CSV with one row per sample: compare groups, plan a sample size, make a figure, check two methods agree, or add another table's columns." onClose={onClose}>
      <FolderPicker title="Table" tall start={folder ?? roots?.start ?? roots?.roots[0] ?? null} mode={{ kind: "table", onPick: setPath }} onCancel={onClose} />
    </Dialog>
  );
}
