import { useState } from "react";
import { ChevronRight, RotateCcw } from "lucide-react";
import { ICON } from "./icon";
import type { ChannelInfo, Param } from "@/api/types";
import { formatWindows, parseWindows } from "@/lib/windows";
import { ExtraField, isExtra, type FieldContext } from "./ExtraFields";
import { Field, useFieldDescription } from "./Field";
import { Select, Switch, TextInput } from "./Form";
import { Slider } from "./Slider";
import { limitsOf, openOf, settingProblem, shownParams, type SettingValues } from "./settingsModel";
import s from "./SettingsForm.module.css";

/** Depth windows typed as "0-100, 0-200, full"; the text is kept while it reads as the value. */
function WindowsInput({ id, value, onChange }: { id: string; value: unknown; onChange: (v: unknown) => void }) {
  const [text, setText] = useState(() => formatWindows(value));
  const describedBy = useFieldDescription();
  const shown = JSON.stringify(parseWindows(text)) === JSON.stringify(value) ? text : formatWindows(value);
  return (
    <input
      id={id}
      className={s.text}
      aria-describedby={describedBy}
      value={shown}
      spellCheck={false}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parseWindows(e.target.value));
      }}
    />
  );
}

export type { SettingValues };

/** "8 more settings, all at their defaults" or "8 more settings, 2 changed". */
export function moreText(advanced: Param[], values: SettingValues): string {
  const changed = advanced.filter((p) => p.name in values && JSON.stringify(values[p.name]) !== JSON.stringify(p.default)).length;
  const n = `${advanced.length} more ${advanced.length === 1 ? "setting" : "settings"}`;
  if (changed === 0) return advanced.length === 1 ? `${n}, at its default` : `${n}, all at their defaults`;
  return `${n}, ${changed} changed`;
}

/** Each parameter's default, as the server's catalog states it. */
export function defaultValues(params: Param[]): SettingValues {
  return Object.fromEntries(params.map((p) => [p.name, p.default]));
}

// Slider bounds when the catalog gives only a lower bound (e.g. "≥ 0").
function bounds(p: Param, value: number): [number, number] {
  const lo = p.min ?? 0;
  const hi = p.max ?? Math.max(lo + 1, (typeof p.default === "number" ? p.default : value) * 4, value * 1.5, 1);
  return [lo, hi];
}

interface SettingsFormProps {
  params: Param[];
  values: SettingValues;
  onChange: (name: string, value: unknown) => void;
  /** The open stack's channels, for "channel" settings. */
  channels?: ChannelInfo[];
  /** The input table and the palette, for column and colour settings. */
  context?: FieldContext;
  /** Put every setting back to its default; offered while any differs from it. */
  onReset?: () => void;
}

/** Whether any setting holds a value other than its default. */
const anyChanged = (params: Param[], values: SettingValues) => params.some((p) => p.name in values && JSON.stringify(values[p.name]) !== JSON.stringify(p.default));

/** A settings form generated from an analysis's or command's catalog entry: common
    settings first, advanced ones folded under "More settings"; a setting that needs
    another's value shows only with it. */
export function SettingsForm({ params, values, onChange, channels = [], context = {}, onReset }: SettingsFormProps) {
  const [more, setMore] = useState(false);
  const shown = shownParams(params, values);
  const basic = shown.filter((p) => !p.advanced);
  const advanced = shown.filter((p) => p.advanced);
  const row = (p: Param) =>
    isExtra(p) ? (
      <ExtraField key={p.name} param={p} value={values[p.name]} onChange={(v) => onChange(p.name, v)} context={{ ...context, values }} />
    ) : (
      <SettingRow key={p.name} param={p} value={values[p.name]} onChange={(v) => onChange(p.name, v)} channels={channels} />
    );
  return (
    <div className={s.form}>
      {basic.map(row)}
      {advanced.length > 0 && (
        <>
          <button type="button" className={s.more} aria-expanded={more} onClick={() => setMore(!more)}>
            <span>{more ? "Fewer settings" : moreText(advanced, values)}</span>
            <ChevronRight {...ICON} className={more ? s.moreOpen : undefined} aria-hidden="true" />
          </button>
          {more && advanced.map(row)}
        </>
      )}
      {onReset && anyChanged(params, values) && (
        <button type="button" className={s.more} onClick={onReset}>
          <RotateCcw {...ICON} aria-hidden="true" />
          <span>Reset to defaults</span>
        </button>
      )}
    </div>
  );
}

/** One of the choices, or none when the setting has no default. */
function ChoiceRow({ param: p, value, onChange }: { param: Param; value: unknown; onChange: (v: unknown) => void }) {
  const id = `setting-${p.name}`;
  return (
    <Field label={p.label} help={p.help} htmlFor={id}>
      <Select quiet id={id} value={String(value ?? "")} onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}>
        {p.default === null && <option value="">{p.choice_labels?.[""] ?? "None"}</option>}
        {(p.choices ?? []).map((c) => (
          <option key={c} value={c}>
            {p.choice_labels?.[c] ?? c}
          </option>
        ))}
      </Select>
    </Field>
  );
}

/** The stack's channels by name; a value they do not hold (a channel carried from another
    stack, or one named) is listed as itself, so the form never shows another channel than the one sent. */
function ChannelRow({ param: p, value, onChange, channels }: { param: Param; value: unknown; onChange: (v: unknown) => void; channels: ChannelInfo[] }) {
  const id = `setting-${p.name}`;
  const listed = channels.length ? channels.map((c) => ({ value: String(c.index), name: c.name })) : [{ value: "0", name: "Channel 1" }];
  const current = value === null || value === undefined || value === "" ? "" : String(value);
  const extra = current !== "" && !listed.some((c) => c.value === current) ? { value: current, name: typeof value === "number" ? `Channel ${value + 1}` : current } : null;
  // a carried channel number takes its place among the others; a name comes last
  const options = !extra ? listed : typeof value === "number" ? [...listed, extra].sort((a, b) => Number(a.value) - Number(b.value)) : [...listed, extra];
  return (
    <Field label={p.label} help={p.help} htmlFor={id}>
      <Select
        quiet
        id={id}
        value={current}
        onChange={(e) => {
          const v = e.target.value;
          onChange(v === "" ? null : v === extra?.value ? value : Number(v));
        }}
      >
        {p.default === null && <option value="">{p.choice_labels?.[""] ?? "Automatic"}</option>}
        {options.map((c) => (
          <option key={c.value} value={c.value}>
            {c.name}
          </option>
        ))}
      </Select>
    </Field>
  );
}

function SettingRow({ param: p, value, onChange, channels }: { param: Param; value: unknown; onChange: (v: unknown) => void; channels: ChannelInfo[] }) {
  const id = `setting-${p.name}`;
  if (p.kind === "number" || p.kind === "integer") {
    const v = typeof value === "number" ? value : Number(p.default ?? 0);
    const [lo, hi] = bounds(p, v);
    return (
      <Slider id={id} label={p.label} heading={p.label} help={p.help} value={v} onChange={onChange} min={lo} max={hi} limits={limitsOf(p)} open={openOf(p)} step={p.step} unit={p.unit} integer={p.kind === "integer"} />
    );
  }
  if (p.kind === "boolean") {
    return (
      <Field label={p.label} help={p.help} htmlFor={id}>
        <Switch id={id} label={p.label} checked={Boolean(value)} onChange={onChange} />
      </Field>
    );
  }
  if (p.kind === "choice") return <ChoiceRow param={p} value={value} onChange={onChange} />;
  if (p.kind === "channel") return <ChannelRow param={p} value={value} onChange={onChange} channels={channels} />;
  const problem = settingProblem(p, value);
  return (
    <div>
      <Field label={p.label} help={p.help} inline={p.kind !== "windows"} htmlFor={id}>
        {p.kind === "windows" ? <WindowsInput id={id} value={value} onChange={onChange} /> : <TextInput id={id} value={String(value ?? "")} onChange={onChange} aria-invalid={!!problem} />}
      </Field>
      {problem && (
        <p className={s.problem} role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
