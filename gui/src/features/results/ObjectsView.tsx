import { labelWithUnit } from "@/lib/metrics";
import { useState } from "react";
import type { AnalysisId, Table } from "@/api/types";
import { Field, Segmented, Select } from "@/components";
import { scatterGroups } from "./chartModel";
import { countedRows } from "./domainsModel";
import { objectGroups, objectMeasures } from "./objectsModel";
import { RoseChart } from "./RoseChart";
import { ScatterChart } from "./ScatterChart";
import { SizeHistogram, type HistogramWords } from "./SizeHistogram";
import { columnSpec, type MetricSpec } from "./summaryModel";
import type { ChosenColors } from "./board/runFacts";
import s from "./SummaryTab.module.css";
import x from "./extras.module.css";

/** Words for a per-object table's things: "objects" (objects.csv) or "structures" (domains). */
interface ObjectWords {
  /** Plural, in a sentence ("objects"). */
  things: string;
  /** The chart title's first word ("Object"). */
  thing: string;
  /** The title of the diameter chart, when it differs ("Structure diameters"). */
  diameterTitle?: string;
}

interface ObjectsViewProps {
  table: Table;
  tool: AnalysisId;
  /** The column naming each row's condition. */
  group: string;
  order: string[];
  /** The control condition, drawn in grey. */
  control: string | null;
  /** The colour the user chose for the control, when not the grey. */
  chosen?: ChosenColors;
  /** The large-size line on the diameter histogram, or null. */
  threshold: number | null;
  words: ObjectWords;
}

type View = "one" | "two";

/** Where a measure's histogram starts: 1 for elongation (never below), else at a round step under the smallest value, so a
    diameter's axis never opens on empty µm below its smallest object (design r3 R3-13). */
export const histStart = (column: string): number | null => (column === "elongation" ? 1 : null);

/** Every per-object measure, picked from a menu named by the metric dictionary: one measure's distribution per condition (a rose for angles), or two against each other. */
export function ObjectsView({ table, tool, group, order, control, chosen, threshold, words }: ObjectsViewProps) {
  const measures = objectMeasures(table).map((c) => columnSpec(tool, c));
  const columns = measures.map((m) => m.column);
  const [view, setView] = useState<View>("one");
  const [one, setOne] = useState("eq_diameter_um");
  // size against shape, else against depth: never diameter against the volume it is worked out from (design r3 R3-14)
  const [pair, setPair] = useState<[string, string]>(["eq_diameter_um", columns.find((c) => c !== "eq_diameter_um" && c.includes("elongation")) ?? columns.find((c) => c === "centroid_z_um") ?? columns.find((c) => !["eq_diameter_um", "volume_um3", "area_um2"].includes(c)) ?? columns[1] ?? ""]);
  const find = (c: string) => measures.find((m) => m.column === c) ?? measures[0]!;
  if (measures.length === 0) return <p className={x.note}>No {words.things} were measured.</p>;
  const label = (m: MetricSpec) => ((m.format === "number" ? labelWithUnit(m.label, m.unit) : m.label));
  const menu = (value: string, onChange: (v: string) => void, name: string) => (
    <Field label={name}>
      <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label={name} title={find(value).help}>
        {measures.map((m) => (
          <option key={m.column} value={m.column}>
            {label(m)}
          </option>
        ))}
      </Select>
    </Field>
  );
  return (
    // inside its section already: no second padding, so the controls start on the section's x
    <div className={x.stack}>
      <div className={x.controls}>
        {measures.length > 1 && (
          <Segmented label={`${words.thing} view`} size="sm" value={view} onChange={setView} options={[{ value: "one", label: "One measure" }, { value: "two", label: "Two measures" }]} />
        )}
        {(view === "one" || measures.length < 2) && menu(find(one).column, setOne, `${words.thing} measure`)}
      </div>
      {view === "one" || measures.length < 2 ? (
        <OneMeasure table={table} group={group} order={order} control={control} chosen={chosen} threshold={threshold} words={words} measure={find(one)} />
      ) : (
        <ScatterChart
          groups={scatterGroups(countedRows(table), { x: pair[0], y: pair[1], group, label: table.columns.includes("file") ? "file" : "stack" }, order, undefined, control)}
          x={find(pair[0])}
          y={find(pair[1])}
          title={`${find(pair[1]).label} against ${find(pair[0]).label.toLowerCase()}`}
          help={`Each point is one ${words.things.replace(/s$/, "")}; its colour and shape give the condition.`}
          things={words.things}
          controls={
            <div className={x.controls}>
              {menu(find(pair[0]).column, (v) => setPair([v, pair[1]]), "Across")}
              {menu(find(pair[1]).column, (v) => setPair([pair[0], v]), "Up")}
            </div>
          }
        />
      )}
    </div>
  );
}

/** One measure of every object per condition: a rose for an angle, else small-multiple histograms. */
function OneMeasure({ table, group, order, control, chosen, threshold, words, measure: m }: Omit<ObjectsViewProps, "tool"> & { measure: MetricSpec }) {
  const groups = objectGroups(table, m.column, order, group, control);
  const title = m.column === "eq_diameter_um" && words.diameterTitle ? words.diameterTitle : `${words.thing} ${m.label.toLowerCase()}`;
  if (m.circular) {
    return (
      <RoseChart
        groups={groups.map((g) => (chosen?.[g.name] ? { ...g, color: chosen[g.name] } : g))}
        period={m.circular}
        title={title}
        help={`${m.help} Each wedge counts the ${words.things} in one 15° slice; the longer the wedge, the more ${words.things}.`}
        things={words.things}
      />
    );
  }
  return (
    <div className={x.stack}>
      <div className={s.chartCard}>
        <SizeHistogram
          groups={groups}
          threshold={m.column === "eq_diameter_um" ? threshold : null}
          unit={m.format === "number" ? (m.unit ?? "") : ""}
          start={histStart(m.column)}
          words={{ title, things: words.things, measure: m.label, empty: `No ${words.things.replace(/s$/, "")} has a value for this measure.` } satisfies HistogramWords}
        />
      </div>
    </div>
  );
}
