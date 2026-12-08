import { useState } from "react";
import type { ChannelInfo, Param } from "@/api/types";
import { formatWindows, parseWindows } from "@/lib/windows";
import { Field, Select, Slider, Switch } from "./Form";
import s from "./SettingsForm.module.css";

/** Depth windows typed as "0-100, 0-200, full"; the text is kept while it reads as the value. */
function WindowsInput({ id, value, onChange }: { id: string; value: unknown; onChange: (v: unknown) => void }) {
  const [text, setText] = useState(() => formatWindows(value));
  const shown = JSON.stringify(parseWindows(text)) === JSON.stringify(value) ? text : formatWindows(value);
  return (
    <input
      id={id}
      className={s.text}
      value={shown}
      spellCheck={false}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parseWindows(e.target.value));
      }}
    />
  );
}

export type SettingValues = Record<string, unknown>;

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
}

/** A settings form generated from an analysis's catalog entry: common settings
    first, advanced ones folded under "More settings". */
export function SettingsForm({ params, values, onChange, channels = [] }: SettingsFormProps) {
  const [more, setMore] = useState(false);
  const basic = params.filter((p) => !p.advanced);
  const advanced = params.filter((p) => p.advanced);
  const row = (p: Param) => <SettingRow key={p.name} param={p} value={values[p.name]} onChange={(v) => onChange(p.name, v)} channels={channels} />;
  return (
    <div className={s.form}>
      {basic.map(row)}
      {advanced.length > 0 && (
        <>
          <button type="button" className={s.more} aria-expanded={more} onClick={() => setMore(!more)}>
            {more ? "Fewer settings" : `More settings (${advanced.length})`}
          </button>
          {more && advanced.map(row)}
        </>
      )}
    </div>
  );
}

function SettingRow({ param: p, value, onChange, channels }: { param: Param; value: unknown; onChange: (v: unknown) => void; channels: ChannelInfo[] }) {
  const id = `setting-${p.name}`;
  if (p.kind === "number" || p.kind === "integer") {
    const v = typeof value === "number" ? value : Number(p.default ?? 0);
    const [lo, hi] = bounds(p, v);
    return (
      <Field label={p.label} help={p.help} inline={false} htmlFor={id}>
        <Slider id={id} label={p.label} value={v} onChange={onChange} min={lo} max={hi} step={p.step} unit={p.unit} integer={p.kind === "integer"} />
      </Field>
    );
  }
  if (p.kind === "boolean") {
    return (
      <Field label={p.label} help={p.help} htmlFor={id}>
        <Switch id={id} label={p.label} checked={Boolean(value)} onChange={onChange} />
      </Field>
    );
  }
  if (p.kind === "choice") {
    return (
      <Field label={p.label} help={p.help} htmlFor={id}>
        <Select id={id} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
          {(p.choices ?? []).map((c) => (
            <option key={c} value={c}>
              {p.choice_labels?.[c] ?? c}
            </option>
          ))}
        </Select>
      </Field>
    );
  }
  if (p.kind === "channel") {
    const automatic = p.default === null;
    return (
      <Field label={p.label} help={p.help} htmlFor={id}>
        <Select
          id={id}
          value={value === null || value === undefined || value === "" ? "" : String(value)}
          onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
        >
          {automatic && <option value="">Automatic</option>}
          {(channels.length ? channels : [{ index: 0, name: "Channel 0" } as ChannelInfo]).map((c) => (
            <option key={c.index} value={c.index}>
              {c.name}
            </option>
          ))}
        </Select>
      </Field>
    );
  }
  return (
    <Field label={p.label} help={p.help} inline={p.kind !== "windows"} htmlFor={id}>
      {p.kind === "windows" ? (
        <WindowsInput id={id} value={value} onChange={onChange} />
      ) : (
        <input id={id} className={s.text} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}
