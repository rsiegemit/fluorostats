import { useState } from "react";
import type { CommandId, Table } from "@/api/types";
import { ActionMenu, type ActionItem, type SettingValues } from "@/components";
import { CommandDialog, type ParentRun } from "@/features/commands/CommandDialog";
import { TABLE_COMMANDS } from "@/features/commands/TableActions";
import { isResultsTable, resultFigure } from "./tableModel";

interface Chosen {
  command: CommandId;
  input: string;
  variant?: string;
  given?: SettingValues;
}

interface AnalyseMenuProps {
  file: { path: string; name: string };
  table: Table;
  /** The table the commands run on (the open one, or the run's per-sample table); null when none can be compared. */
  target: string | null;
  /** The run the table is of. */
  run?: ParentRun;
  charting: boolean;
  onChart: (on: boolean) => void;
}

/** The menu items: the table commands, a journal figure of a table of test results, and the chart switch, each group under a hairline. */
function analyseItems({ file, table, target, charting, onChart }: AnalyseMenuProps, choose: (c: Chosen) => void): ActionItem[] {
  const preset = isResultsTable(file.name, table) ? resultFigure(table) : null;
  const commands: ActionItem[] = target ? TABLE_COMMANDS.map((c) => ({ key: c.id, label: c.text, onSelect: () => choose({ command: c.id, input: target }) })) : [];
  const figure: ActionItem[] = preset
    ? [{ key: "result-figure", label: "Make a figure of this table…", group: commands.length > 0, onSelect: () => choose({ command: "figure", input: file.path, variant: preset.variant, given: preset.values }) }]
    : [];
  const before = commands.length + figure.length > 0;
  return [...commands, ...figure, { key: "chart", label: "Chart this table", checked: charting, group: before, onSelect: () => onChart(!charting) }];
}

/** The Tables toolbar's one quiet "Analyse" menu, so the toolbar stays a single row. */
export function AnalyseMenu(props: AnalyseMenuProps) {
  const [chosen, setChosen] = useState<Chosen | null>(null);
  return (
    <>
      <ActionMenu label="Analyse" text="Analyse" items={analyseItems(props, setChosen)} />
      {chosen && <CommandDialog {...chosen} run={props.run} onClose={() => setChosen(null)} />}
    </>
  );
}
