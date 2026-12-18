import { useState } from "react";
import type { CommandId, Table } from "@/api/types";
import { useRoots } from "@/api/hooks";
import { ActionMenu, type ActionItem, type SettingValues } from "@/components";
import { CommandDialog } from "@/features/commands/CommandDialog";
import { TABLE_COMMANDS } from "@/features/commands/TableActions";
import { trendMinGroups } from "@/lib/trendMin";
import { TOOLS } from "@/lib/tools";
import { truthStart } from "./ScoreRun";
import { isResultsTable, resultFigure } from "./tableModel";
import type { ParentRun } from "@/features/commands/commandModel";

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

/** The groups of a table the commands run on (its condition or group column's values); null when it names none. */
function groupsIn(table: Table): number | null {
  const at = ["group", "condition"].map((c) => table.columns.indexOf(c)).find((i) => i >= 0);
  return at === undefined ? null : new Set(table.rows.map((r) => String(r[at] ?? ""))).size;
}

/** "Test a trend (needs 3 or more conditions)" when `groups` are known and too few for a trend; else null. */
export function tooFewForTrend(groups: number | null): string | null {
  return groups !== null && groups < trendMinGroups() ? `${TOOLS.trend.name} (needs ${trendMinGroups()} or more conditions)` : null;
}

/**
 * The menu items: the table commands, then the chart switch under a hairline. There is one
 * "Make a figure…": on a table of test results it draws that table (a forest, heatmap or
 * lollipop of its estimate), on any other the per-sample figure.
 */
function analyseItems({ file, table, target, run, charting, onChart }: AnalyseMenuProps, choose: (c: Chosen) => void): ActionItem[] {
  const preset = isResultsTable(file.name, table) ? resultFigure(table) : null;
  const ofResults: Chosen | null = preset ? { command: "figure", input: file.path, variant: preset.variant, given: preset.values } : null;
  const commands: ActionItem[] = TABLE_COMMANDS.flatMap((c) => {
    const chosen = c.id === "figure" && ofResults ? ofResults : target ? { command: c.id, input: target, given: c.given } : null;
    // a trend across too few conditions is refused by its dialog: the item says so and is not offered (r14 walk-3 R13-14)
    const few = c.key === "trend" && target ? tooFewForTrend(target === file.path ? groupsIn(table) : (run?.order?.length ?? null)) : null;
    return chosen ? [{ key: c.key, label: few ?? c.text, disabled: !!few, onSelect: () => choose(chosen) }] : [];
  });
  return [...commands, { key: "chart", label: "Chart this table", checked: charting, group: commands.length > 0, onSelect: () => onChart(!charting) }];
}

/** The Tables toolbar's one quiet "Analyse" menu, so the toolbar stays a single row. */
export function AnalyseMenu(props: AnalyseMenuProps) {
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const roots = useRoots().data?.roots ?? [];
  return (
    <>
      <ActionMenu label="Analyse" text="Analyse" items={analyseItems(props, setChosen)} />
      {/* a second input (another table) is chosen beside the data the run read, where Score's chooser opens */}
      {chosen && <CommandDialog {...chosen} run={props.run} browseFrom={truthStart(props.run?.read ?? null, roots)} onClose={() => setChosen(null)} />}
    </>
  );
}
