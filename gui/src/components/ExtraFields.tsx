// The settings of the table and stack commands beyond the analyses' own kinds:
// several choices, table columns, a group, row filters, a colour, and numbers that
// may be left to the command ("Automatic"). Rendered by SettingsForm.

import clsx from "clsx";
import { useState } from "react";
import { X } from "lucide-react";
import { ICON } from "./icon";
import type { Param, Swatch } from "@/api/types";
import { metricInfo } from "@/lib/metrics";
import { Button, IconButton } from "./Button";
import { Field } from "./Field";
import { Select, Switch } from "./Form";
import { NumberInput, Slider } from "./Slider";
import { limitsOf, openOf, splitFilter, type TableContext } from "./settingsModel";
import { HintedSet } from "./HintedSet";
import { OrderField } from "./OrderField";
import s from "./SettingsForm.module.css";

export interface FieldContext {
  /** The input table's columns, for column settings. */
  table?: TableContext;
  /** The colours a colour setting offers. */
  palette?: Swatch[];
}

interface FieldProps {
  param: Param;
  value: unknown;
  onChange: (v: unknown) => void;
  context: FieldContext;
}

const asList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

/** A list longer than this gets a filter field above it. */
const FILTER_FROM = 7;

/** Whether an option's name (or its column id) holds every word typed, in any case. */
const matches = (o: { label: string; title?: string }, query: string) => {
  const text = `${o.label} ${o.title ?? ""}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((w) => text.includes(w));
};

/** The chosen items of a list, e.g. the measures to compare: one row and switch each, as a settings list
    draws them; a long list has a filter, and the count chosen sits beside its name. */
function CheckList({ param: p, value, onChange, options }: Omit<FieldProps, "context"> & { options: { value: string; label: string; title?: string }[] }) {
  const ticked = asList(value);
  const [query, setQuery] = useState("");
  const toggle = (v: string) => onChange(ticked.includes(v) ? ticked.filter((t) => t !== v) : [...ticked, v]);
  const shown = query.trim() ? options.filter((o) => matches(o, query.trim())) : options;
  const chosen = ticked.filter((t) => options.some((o) => o.value === t)).length;
  return (
    <HintedSet label={p.label} help={p.help} aside={options.length > 0 && chosen > 0 ? `${chosen} chosen` : undefined}>
      {options.length === 0 && <p className={s.none}>Nothing to choose from.</p>}
      {options.length >= FILTER_FROM && (
        <input type="search" className={s.filterField} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter" aria-label={`Filter ${p.label.toLowerCase()}`} />
      )}
      {options.length > 0 && (
        <div className={s.switchList}>
          {shown.length === 0 && <p className={s.none}>No {p.label.toLowerCase()} match “{query.trim()}”.</p>}
          {shown.map((o) => (
            <div key={o.value} className={s.switchRow} title={o.title && o.title !== o.label ? o.title : undefined}>
              <Switch label={o.label} showLabel checked={ticked.includes(o.value)} onChange={() => toggle(o.value)} />
            </div>
          ))}
        </div>
      )}
    </HintedSet>
  );
}

/** The columns that can group samples: none of the run's bookkeeping numbers (pixel size, a fit's 1/0) nor a yes/no column. */
const groupable = (table: TableContext | undefined) =>
  (table?.columns ?? []).filter((c) => !(table?.numeric.includes(c) && metricInfo(c).bookkeeping) && !(table?.values?.[c]?.length && table.values[c]!.every((v) => /^(true|false)$/i.test(v))));

/** The table's measures: its numeric columns, without the run's bookkeeping (pixel size, slice count, yes/no flags). */
const measures = (table: TableContext | undefined) => (table?.numeric ?? []).filter((c) => !metricInfo(c).bookkeeping);

/** The columns a column setting (the groups, a pair's method) offers: every one but the run's bookkeeping (yes/no flags, pixel size, a QC share). */
const columnChoices = (table: TableContext | undefined) => (table?.columns ?? []).filter((c) => !metricInfo(c).bookkeeping);

function listOptions(p: Param, table: TableContext | undefined) {
  if (p.kind === "choices") return (p.choices ?? []).map((c) => ({ value: c, label: p.choice_labels?.[c] ?? c }));
  const cols = (p.kind === "metrics" ? measures(table) : table?.columns) ?? [];
  return cols.map((c) => ({ value: c, label: table?.columnLabels?.[c] ?? (p.kind === "metrics" ? metricInfo(c).label : c), title: c }));
}

/** One value from a list (a column, or a value of the group column), or none. */
function Pick({ param: p, value, onChange, options, labels }: Omit<FieldProps, "context"> & { options: string[]; labels?: Record<string, string> }) {
  const id = `setting-${p.name}`;
  return (
    <Field label={p.label} help={p.help} htmlFor={id}>
      <Select id={id} value={value === null || value === undefined ? "" : String(value)} onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}>
        <option value="">{p.choice_labels?.[""] ?? "Not set"}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {labels?.[o] ?? o}
          </option>
        ))}
      </Select>
    </Field>
  );
}

/** A colour from the colour-blind-safe palette, or the command's default. */
export function SwatchPicker({ label, value, onChange, palette, emptyLabel = "Default" }: { label: string; value: string | null; onChange: (v: string | null) => void; palette: Swatch[]; emptyLabel?: string }) {
  const chosen = value?.toLowerCase() ?? null;
  return (
    <div className={s.swatches} role="radiogroup" aria-label={label}>
      <button type="button" role="radio" aria-checked={chosen === null} className={clsx(s.swatch, s.swatchNone, chosen === null && s.swatchOn)} onClick={() => onChange(null)}>
        {emptyLabel}
      </button>
      {palette.map((c) => (
        <button
          key={c.hex}
          type="button"
          role="radio"
          aria-checked={chosen === c.hex.toLowerCase()}
          aria-label={c.name}
          title={c.name}
          className={clsx(s.swatch, chosen === c.hex.toLowerCase() && s.swatchOn)}
          style={{ background: c.hex }}
          onClick={() => onChange(c.hex)}
        />
      ))}
    </div>
  );
}

/** The value an "Automatic" number takes when it is set by hand. */
function firstValue(p: Param): number | number[] {
  const lo = p.min ?? 1;
  if (p.kind !== "numbers") return lo;
  const n = p.count ?? 2;
  return n === 2 ? [lo, p.max ?? lo + 1] : Array.from({ length: n }, () => lo);
}

/** Numbers that may be left to the command: "Automatic", or typed. */
function OptionalNumbers({ param: p, value, onChange }: Omit<FieldProps, "context">) {
  const id = `setting-${p.name}`;
  const auto = value === null || value === undefined;
  const integer = p.kind === "integer" || (p.kind === "numbers" && p.step === 1);
  const list = Array.isArray(value) ? value.map(Number) : null;
  return (
    <Field label={p.label} help={p.help} htmlFor={id} inline={false}>
      <div className={s.optional}>
        <label className={s.auto}>
          <Switch id={id} label={`${p.label}: automatic`} checked={auto} onChange={(on) => onChange(on ? null : firstValue(p))} />
          <span>Automatic</span>
        </label>
        {!auto && list && (
          <span className={s.numbers}>
            {list.map((v, i) => (
              <NumberInput key={i} value={v} min={limitsOf(p)[0]} max={limitsOf(p)[1]} open={openOf(p)} step={p.step} unit={p.unit} integer={integer} aria-label={`${p.label} ${i + 1}`} onChange={(x) => onChange(list.map((y, j) => (j === i ? x : y)))} />
            ))}
          </span>
        )}
        {!auto && !list && (
          <Slider label={p.label} value={Number(value)} onChange={onChange} min={p.min ?? 0} max={p.max ?? Math.max(1, Number(value) * 4)} limits={limitsOf(p)} open={openOf(p)} step={p.step} unit={p.unit} integer={integer} />
        )}
      </div>
    </Field>
  );
}

/** Fixed-count numbers with values, e.g. a smoothing per axis. */
function Numbers({ param: p, value, onChange }: Omit<FieldProps, "context">) {
  const list = Array.isArray(value) ? value.map(Number) : [];
  return (
    <Field label={p.label} help={p.help} inline={false}>
      <span className={s.numbers}>
        {list.map((v, i) => (
          <NumberInput key={i} value={v} min={limitsOf(p)[0]} max={limitsOf(p)[1]} open={openOf(p)} step={p.step} unit={p.unit} aria-label={`${p.label} ${i + 1}`} onChange={(x) => onChange(list.map((y, j) => (j === i ? x : y)))} />
        ))}
      </span>
    </Field>
  );
}

/** One row filter: "Only rows where [column] is [value]", and a button that removes it. */
interface FilterRowProps {
  label: string;
  filter: string;
  values: Record<string, string[]>;
  labels?: Record<string, string>;
  valueLabels?: Record<string, Record<string, string>>;
  onChange: (f: string) => void;
  onRemove: () => void;
}

function FilterRow({ label, filter, values, labels, valueLabels, onChange, onRemove }: FilterRowProps) {
  const { column, value } = splitFilter(filter);
  const options = values[column] ?? [];
  const word = (v: string) => valueLabels?.[column]?.[v] ?? v;
  return (
    <div className={s.filter}>
      <Select aria-label={`${label}: column`} value={column} onChange={(e) => onChange(`${e.target.value}=${values[e.target.value]?.[0] ?? ""}`)}>
        {!(column in values) && <option value={column}>{labels?.[column] ?? column}</option>}
        {Object.keys(values).map((c) => (
          <option key={c} value={c}>
            {labels?.[c] ?? c}
          </option>
        ))}
      </Select>
      <span>is</span>
      <Select aria-label={`${label}: ${column} is`} value={value} onChange={(e) => onChange(`${column}=${e.target.value}`)}>
        {!options.includes(value) && <option value={value}>{word(value)}</option>}
        {options.map((v) => (
          <option key={v} value={v}>
            {word(v)}
          </option>
        ))}
      </Select>
      <IconButton size="sm" label={`Remove the filter ${labels?.[column] ?? column} is ${word(value)}`} icon={<X {...ICON} />} onClick={onRemove} />
    </div>
  );
}

/** Rows to keep, each a text column and one of its values ("COLUMN=VALUE"); every filter must hold. */
function Filters({ param: p, value, onChange, values, labels, valueLabels }: Omit<FieldProps, "context"> & Pick<FilterRowProps, "values" | "labels" | "valueLabels">) {
  const filters = asList(value);
  const first = Object.keys(values)[0];
  return (
    <HintedSet label={p.label} help={p.help}>
      {filters.map((f, i) => (
        <FilterRow
          key={i}
          label={p.label}
          filter={f}
          values={values}
          labels={labels}
          valueLabels={valueLabels}
          onChange={(next) => onChange(filters.map((g, j) => (j === i ? next : g)))}
          onRemove={() => onChange(filters.filter((_, j) => j !== i))}
        />
      ))}
      {first === undefined ? (
        <p className={s.none}>The table has no text column to filter by.</p>
      ) : (
        <Button size="sm" className={s.add} onClick={() => onChange([...filters, `${first}=${values[first]![0]}`])}>
          {filters.length ? "Add another filter" : "Add a filter"}
        </Button>
      )}
    </HintedSet>
  );
}

/** Whether ExtraField draws this setting (else SettingsForm's own rows do). */
export const isExtra = (p: Param) =>
  ["choices", "columns", "metrics", "column", "metric", "group", "color", "numbers", "filters", "order"].includes(p.kind) || (p.default === null && (p.kind === "number" || p.kind === "integer"));

/** A setting of one of the extra kinds. */
export function ExtraField({ param: p, value, onChange, context }: FieldProps) {
  const table = context.table;
  if (p.kind === "choices" || p.kind === "columns" || p.kind === "metrics") return <CheckList param={p} value={value} onChange={onChange} options={listOptions(p, table)} />;
  if (p.kind === "column") return <Pick param={p} value={value} onChange={onChange} options={p.name === "group" ? groupable(table) : columnChoices(table)} labels={table?.columnLabels} />;
  if (p.kind === "metric") return <Pick param={p} value={value} onChange={onChange} options={measures(table)} labels={table?.columnLabels} />;
  if (p.kind === "group") return <Pick param={p} value={value} onChange={onChange} options={table?.groups ?? []} />;
  if (p.kind === "order") return <OrderField label={p.label} help={p.help} value={value} groups={table?.groups ?? []} onChange={onChange} autoFocus={table?.focusOrder} />;
  if (p.kind === "filters") return <Filters param={p} value={value} onChange={onChange} values={table?.values ?? {}} labels={table?.columnLabels} valueLabels={table?.valueLabels} />;
  if (p.kind === "color")
    return (
      <Field label={p.label} help={p.help} inline={false}>
        <SwatchPicker label={p.label} value={typeof value === "string" ? value : null} onChange={onChange} palette={context.palette ?? []} />
      </Field>
    );
  if (p.default === null) return <OptionalNumbers param={p} value={value} onChange={onChange} />;
  return <Numbers param={p} value={value} onChange={onChange} />;
}
