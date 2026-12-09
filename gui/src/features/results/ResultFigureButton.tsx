import { useState } from "react";
import { ChartColumn } from "lucide-react";
import type { Table } from "@/api/types";
import { Button } from "@/components";
import { CommandDialog } from "@/features/commands/CommandDialog";
import { isResultsTable, resultFigure } from "./tableModel";

/** On an open table of test results: the figure command's journal figure of it (forest, heatmap or lollipop), set up for its columns. */
export function ResultFigureButton({ file, table }: { file: { path: string; name: string }; table: Table }) {
  const [open, setOpen] = useState(false);
  const preset = isResultsTable(file.name, table) ? resultFigure(table) : null;
  if (!preset) return null;
  return (
    <>
      <Button variant="quiet" size="sm" icon={<ChartColumn size={14} strokeWidth={1.75} />} onClick={() => setOpen(true)}>
        Make a figure of this table…
      </Button>
      {open && <CommandDialog command="figure" input={file.path} variant={preset.variant} given={preset.values} onClose={() => setOpen(false)} />}
    </>
  );
}
