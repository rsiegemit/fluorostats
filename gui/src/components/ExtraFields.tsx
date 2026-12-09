// The settings of the table and stack commands beyond the analyses' own kinds:
// several choices, table columns, a group, a colour, and numbers that may be left
// to the command ("Automatic"). Rendered by SettingsForm.

import clsx from "clsx";
import type { Param, Swatch } from "@/api/types";
import { metricInfo } from "@/lib/metrics";
import { Field, NumberInput, Select, Slider, Switch } from "./Form";
import type { TableContext } from "./settingsModel";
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

/** Ticked items of a list, e.g. the measures to compare. */
function CheckList({ param: p, value, onChange, options }: Omit<FieldProps, "context"> & { options: { value: string; label: string; title?: string }[] }) {
  const ticked = asList(value);
  const toggle = (v: string) => onChange(ticked.includes(v) ? ticked.filter((t) => t !== v) : [...ticked, v]);
  return (
    <fieldset className={s.checks}>
      <legend className={s.legend}>{p.label}</legend>
      {options.length === 0 && <p className={s.none}>Nothing to choose from.</p>}
      {options.map((o) => (
        <label key={o.value} className={s.check} title={o.title}>
          <input type="checkbox" checked={ticked.includes(o.value)} onChange={() => toggle(o.value)} />
          <span>{o.label}</span>
        </label>
      ))}
      <p className={s.help}>{p.help}</p>
    </fieldset>
  );
}

function listOptions(p: Param, table: TableContext | undefined) {
  if (p.kind === "choices") return (p.choices ?? []).map((c) => ({ value: c, label: p.choice_labels?.[c] ?? c }));
  const cols = (p.kind === "metrics" ? table?.numeric : table?.columns) ?? [];
  return cols.map((c) => ({ value: c, label: p.kind === "metrics" ? metricInfo(c).label : c, title: c }));
}

/** One value from a list (a column, or a value of the group column), or none. */
function Pick({ param: p, value, onChange, options }: Omit<FieldProps, "context"> & { options: string[] }) {
  const id = `setting-${p.name}`;
  return (
    <Field label={p.label} help={p.help} htmlFor={id}>
      <Select id={id} value={value === null || value === undefined ? "" : String(value)} onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}>
        <option value="">{p.choice_labels?.[""] ?? "Not set"}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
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
              <NumberInput key={i} value={v} min={p.min} max={p.max} step={p.step} unit={p.unit} integer={integer} aria-label={`${p.label} ${i + 1}`} onChange={(x) => onChange(list.map((y, j) => (j === i ? x : y)))} />
            ))}
          </span>
        )}
        {!auto && !list && (
          <Slider label={p.label} value={Number(value)} onChange={onChange} min={p.min ?? 0} max={p.max ?? Math.max(1, Number(value) * 4)} step={p.step} unit={p.unit} integer={integer} />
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
          <NumberInput key={i} value={v} min={p.min} max={p.max} step={p.step} unit={p.unit} aria-label={`${p.label} ${i + 1}`} onChange={(x) => onChange(list.map((y, j) => (j === i ? x : y)))} />
        ))}
      </span>
    </Field>
  );
}

/** Whether ExtraField draws this setting (else SettingsForm's own rows do). */
export const isExtra = (p: Param) =>
  ["choices", "columns", "metrics", "column", "group", "color", "numbers"].includes(p.kind) || (p.default === null && (p.kind === "number" || p.kind === "integer"));

/** A setting of one of the extra kinds. */
export function ExtraField({ param: p, value, onChange, context }: FieldProps) {
  const table = context.table;
  if (p.kind === "choices" || p.kind === "columns" || p.kind === "metrics") return <CheckList param={p} value={value} onChange={onChange} options={listOptions(p, table)} />;
  if (p.kind === "column") return <Pick param={p} value={value} onChange={onChange} options={table?.columns ?? []} />;
  if (p.kind === "group") return <Pick param={p} value={value} onChange={onChange} options={table?.groups ?? []} />;
  if (p.kind === "color")
    return (
      <Field label={p.label} help={p.help} inline={false}>
        <SwatchPicker label={p.label} value={typeof value === "string" ? value : null} onChange={onChange} palette={context.palette ?? []} />
      </Field>
    );
  if (p.default === null) return <OptionalNumbers param={p} value={value} onChange={onChange} />;
  return <Numbers param={p} value={value} onChange={onChange} />;
}
