import { Fragment, useState, type ReactNode } from "react";
import { ChevronRight, RotateCcw } from "lucide-react";
import { ICON } from "./icon";
import type { ChannelInfo, Param } from "@/api/types";
import { formatWindows, parseWindows } from "@/lib/windows";
import { ExtraField, isExtra, type FieldContext } from "./ExtraFields";
import { Field, useFieldDescription } from "./Field";
import { Select, Switch, TextInput } from "./Form";
import { Slider } from "./Slider";
import { Button } from "./Button";
import { SettingFold } from "./SettingFold";
import { useOpenGroups } from "./openGroups";
import type { Calibration } from "@/lib/calibration";
import { UnitRow } from "./UnitRow";
import { bounds, limitsOf, openOf, placeholderOf, settingProblem, shownParams, switchOf, zeroLabelOf, type SettingValues } from "./settingsModel";
import s from "./SettingsForm.module.css";
import { shownUnits } from "@/lib/metrics";
import type { SettingGroup } from "@/lib/settingGroups";
import { settingLayout } from "@/lib/settingLayout";
import { pairOf, wordInRow } from "@/lib/unitPairs";

/** Depth windows typed as "0-100, 0-200, full"; the text is kept while it reads as the value. */
function WindowsText({ id, value, onChange }: { id: string; value: unknown; onChange: (v: unknown) => void }) {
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

/** The windows field, and one click back to the windows the app fitted to the stacks (`standard`) when others are set
    (fitted to a shallower stack, or typed): a window past a stack's depth is then said where the run is set up. */
function WindowsInput({ id, value, onChange, standard }: { id: string; value: unknown; onChange: (v: unknown) => void; standard: unknown }) {
  const offered = Array.isArray(standard) && standard.length > 0 && !same(value, standard);
  return (
    <>
      <WindowsText id={id} value={value} onChange={onChange} />
      {offered && (
        <Button variant="quiet" size="sm" className={s.standard} onClick={() => onChange(standard)}>
          Use {formatWindows(standard)}
        </Button>
      )}
    </>
  );
}

export type { SettingValues };

/** Values the app filled in rather than the person (read from the stacks' metadata, fitted to them, named from a
    channel, or carried from Explore), and from where. None of them is a change, and none offers a Reset. */
export interface GivenValues {
  values: SettingValues;
  /** "the stack", "Explore": said as "Set from …". */
  from: string;
  /** Where a value came from when not `from`, by setting ("the channel's name", "the stacks' depth"). */
  fromEach?: Readonly<Record<string, string>>;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Whether the person changed the setting: it differs from what the app gave it, else from its default. */
const isChanged = (p: Param, values: SettingValues, given?: GivenValues) =>
  p.name in values && !same(values[p.name], given && p.name in given.values ? given.values[p.name] : p.default);

/** Whether the app set the setting away from its default, and the person left it so. */
const isGiven = (p: Param, values: SettingValues, given?: GivenValues) =>
  !!given && p.name in given.values && p.name in values && same(values[p.name], given.values[p.name]) && !same(values[p.name], p.default);

/** Where the app's value of a setting came from, as "Set from …" says it. */
const givenFrom = (p: Param, given: GivenValues) => given.fromEach?.[p.name] ?? given.from;

/** The most changed settings named before "and N more". */
const NAMED = 2;

/** "8 more settings, all at their defaults", "8 more settings, 1 changed: Stacks at once", "…, 1 set from Explore". */
export function moreText(advanced: Param[], values: SettingValues, given?: GivenValues): string {
  const changed = advanced.filter((p) => isChanged(p, values, given));
  const set = advanced.filter((p) => isGiven(p, values, given));
  const n = `${advanced.length} more ${advanced.length === 1 ? "setting" : "settings"}`;
  if (changed.length === 0 && set.length === 0) return advanced.length === 1 ? `${n}, at its default` : `${n}, all at their defaults`;
  const names = changed.slice(0, NAMED).map((p) => p.label);
  const rest = changed.length - names.length;
  // the settings the app set, counted by where each came from, in the order the settings come
  const sources = [...new Set(set.map((p) => givenFrom(p, given!)))];
  const parts = [
    ...(changed.length ? [`${changed.length} changed: ${rest > 0 ? `${names.join(", ")} and ${rest} more` : names.join(", ")}`] : []),
    ...sources.map((from) => `${set.filter((p) => givenFrom(p, given!) === from).length} set from ${from}`),
  ];
  return `${n}, ${parts.join(", ")}`;
}

/** Each parameter's default, as the server's catalog states it. */
export function defaultValues(params: Param[]): SettingValues {
  return Object.fromEntries(params.map((p) => [p.name, p.default]));
}

/** What a fold's header says of the settings under it, as `moreText` says of all of them: "2 changed, 1 set from Explore"; nothing
    while they are all as they began. A size in two units (`UnitRow`) is one setting. */
export function foldNote(fold: readonly Param[], values: SettingValues, given?: GivenValues): string {
  const names = new Set(fold.map((p) => p.name));
  const rows = fold.flatMap((p) => {
    const pair = pairOf(p.name, names);
    return !pair ? [[p]] : p.name === pair.px ? [fold.filter((q) => q.name === pair.px || q.name === pair.um)] : [];
  });
  const changed = rows.filter((row) => row.some((q) => isChanged(q, values, given)));
  const from = rows.filter((row) => !changed.includes(row)).flatMap((row) => {
    const set = row.find((q) => isGiven(q, values, given));
    return set ? [givenFrom(set, given!)] : [];
  });
  return [...(changed.length ? [`${changed.length} changed`] : []), ...[...new Set(from)].map((f) => `${from.filter((x) => x === f).length} set from ${f}`)].join(", ");
}

interface SettingsFormProps {
  params: Param[];
  values: SettingValues;
  onChange: (name: string, value: unknown) => void;
  /** The open stack's channels, for "channel" settings; null while their names are read (never a stand-in "Channel 1": r14 walk-1 N-4). */
  channels?: ChannelInfo[] | null;
  /** The input table and the palette, for column and colour settings. */
  context?: FieldContext;
  /** Put every setting back to its default; offered while the person has changed any. */
  onReset?: () => void;
  /** Values the app filled in: not changes, and their rows say where they came from. */
  given?: GivenValues;
  /** Switches that cannot apply to the data at hand, by name, and why: shown off and disabled, the reason beside. */
  unavailable?: Readonly<Record<string, string>>;
  /** The advanced settings in labelled groups that open and close, in this order (`SETTING_GROUPS`); without it they sit
      together under one "N more settings". */
  groups?: readonly SettingGroup[];
  /** Several settings at once (a size's unit changed); one by one through `onChange` when not given. */
  onApply?: (set: SettingValues) => void;
  /** The pixel size and z-step the stacks in hand share, so a size changed to the other unit keeps its meaning; none: the number stays. */
  calibration?: Calibration | null;
}

/** The advanced settings laid out by the one rule (`settingLayout`), counted over all of them whatever their `needs`, and the ones of
    it that are shown. A setting that hangs under a switch is in no group: its switch draws it. */
function advancedLayout(params: readonly Param[], present: ReadonlySet<string>, groups: readonly SettingGroup[]) {
  const layout = settingLayout(params.filter((p) => p.advanced && switchOf(p, params) === null), groups);
  return layout.map((g) => ({ ...g, params: g.params.filter((p) => present.has(p.name)) })).filter((g) => g.params.length > 0);
}

/** The advanced settings of a form without groups, under one line that opens them and says what moved. */
function MoreFold({ advanced, values, given, row }: { advanced: Param[]; values: SettingValues; given?: GivenValues; row: (p: Param) => ReactNode }) {
  const [more, setMore] = useState(false);
  return (
    <>
      <button type="button" className={s.more} aria-expanded={more} onClick={() => setMore(!more)}>
        <span>{more ? "Fewer settings" : moreText(advanced, values, given)}</span>
        <ChevronRight {...ICON} className={more ? s.moreOpen : undefined} aria-hidden="true" />
      </button>
      {more && advanced.map(row)}
    </>
  );
}

/** A settings form generated from an analysis's or command's catalog entry: common settings first, the advanced ones
    folded away (in labelled groups, or under one "N more settings"); a setting that needs another's value shows only
    with it. One row type: a menu or a field sits under its label, a slider's value beside it, a switch beside its label. */
export function SettingsForm({ params, values, onChange, channels = [], context = {}, onReset, given, unavailable = {}, groups, calibration, onApply = (set) => Object.entries(set).forEach(([name, v]) => onChange(name, v)) }: SettingsFormProps) {
  // the groups open, by id, kept beyond this form (`useOpenGroups`); a closed group keeps its values, which the form holds
  const { open, toggle } = useOpenGroups();
  const shown = shownParams(params, values);
  // a setting that only means something beside a switch (`needs`) is drawn under it, never in the lists
  const hung = (p: Param) => switchOf(p, params) !== null;
  const basic = shown.filter((p) => !p.advanced && !hung(p));
  const advanced = shown.filter((p) => p.advanced && !hung(p));
  const present = new Set(shown.map((p) => p.name));
  const one = (p: Param) =>
    isExtra(p) ? (
      <ExtraField key={p.name} param={p} value={values[p.name]} onChange={(v) => onChange(p.name, v)} context={{ ...context, values }} />
    ) : (
      <SettingRow key={p.name} param={p} value={values[p.name]} onChange={(v) => onChange(p.name, v)} channels={channels} calibration={calibration} off={unavailable[p.name]} note={isGiven(p, values, given) ? `Set from ${givenFrom(p, given!)}` : undefined} standard={given && p.name in given.values ? given.values[p.name] : undefined} />
    );
  // a size set in pixels or in µm is one row, at the place of its pixel setting
  const sized = (p: Param) => {
    const pair = pairOf(p.name, present);
    if (!pair) return one(p);
    const [px, um] = [params.find((q) => q.name === pair.px)!, params.find((q) => q.name === pair.um)!];
    return p.name === pair.px ? (
      <div key={`${pair.px}+${pair.um}`} className={s.stack}>
        <UnitRow pair={pair} px={px} um={um} values={values} onChange={onChange} onApply={onApply} calibration={calibration} />
      </div>
    ) : null;
  };
  const row = (p: Param) => {
    const under = shown.filter((q) => switchOf(q, params) === p.name);
    return under.length === 0 ? sized(p) : (
      <Fragment key={p.name}>
        {sized(p)}
        <div className={s.dependants}>{under.map(row)}</div>
      </Fragment>
    );
  };
  const layout = groups ? advancedLayout(params, present, groups) : null;
  return (
    <div className={s.form}>
      {basic.map(row)}
      {layout
        ? layout.map((g) =>
            g.fold ? (
              <SettingFold key={g.id} label={g.label} note={foldNote(g.params, values, given)} open={open.includes(g.id)} onToggle={() => toggle(g.id)}>
                {g.params.map(row)}
              </SettingFold>
            ) : (
              <Fragment key={g.id}>{g.params.map(row)}</Fragment>
            ),
          )
        : advanced.length > 0 && <MoreFold advanced={advanced} values={values} given={given} row={row} />}
      {onReset && params.some((p) => isChanged(p, values, given)) && (
        <button type="button" className={s.more} onClick={onReset}>
          <RotateCcw {...ICON} aria-hidden="true" />
          <span>Reset to defaults</span>
        </button>
      )}
    </div>
  );
}

function ChoiceRow({ param: p, value, onChange, note }: { param: Param; value: unknown; onChange: (v: unknown) => void; note?: string }) {
  const id = `setting-${p.name}`;
  return (
    <Field label={p.label} help={p.help} htmlFor={id} note={note} inline={false}>
      <Select id={id} value={String(value ?? "")} onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}>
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

/** What a channel setting reads while the stack's channel names are read. */
export const CHANNELS_READING = "Reading the channel names…";

/** The stack's channels by name; a value they do not hold (a channel carried from another
    stack, or one named) is listed as itself, so the form never shows another channel than the one sent. While the names are
    read (`channels` null), the channel chosen reads so, never a stand-in "Channel 1" (r14 walk-1 N-4). */
function ChannelRow({ param: p, value, onChange, channels, note }: { param: Param; value: unknown; onChange: (v: unknown) => void; channels: ChannelInfo[] | null; note?: string }) {
  const id = `setting-${p.name}`;
  const current = value === null || value === undefined || value === "" ? "" : String(value);
  if (channels === null)
    return (
      <Field label={p.label} help={p.help} htmlFor={id} note={note} inline={false}>
        <Select id={id} value={current} disabled onChange={() => undefined}>
          <option value={current}>{CHANNELS_READING}</option>
        </Select>
      </Field>
    );
  const listed = channels.length ? channels.map((c) => ({ value: String(c.index), name: c.name })) : [{ value: "0", name: "Channel 1" }];
  const extra = current !== "" && !listed.some((c) => c.value === current) ? { value: current, name: typeof value === "number" ? `Channel ${value + 1}` : current } : null;
  // a carried channel number takes its place among the others; a name comes last
  const options = !extra ? listed : typeof value === "number" ? [...listed, extra].sort((a, b) => Number(a.value) - Number(b.value)) : [...listed, extra];
  return (
    <Field label={p.label} help={p.help} htmlFor={id} note={note} inline={false}>
      <Select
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

/** The setting the command takes as one text, "rows,columns" (`--tile-grid`), which the form draws as two numbers. */
const TILE_GRID = "tile_grid";

/** "5,5" as two whole numbers typed apart, rows × columns, each field kept to digits (a comma typed in one never makes a
    third part); what is typed is sent as the text the command takes, even while one of
    the two is empty or wrong, so the problem under the row says what the command would refuse. */
function GridInput({ id, label, value, onChange, invalid }: { id: string; label: string; value: unknown; onChange: (v: unknown) => void; invalid: boolean }) {
  const describedBy = useFieldDescription();
  const [rows = "", columns = ""] = String(value ?? "").split(",");
  const field = (name: string, shown: string, set: (t: string) => string, first?: boolean) => (
    <input id={first ? id : undefined} className={s.text} inputMode="numeric" spellCheck={false} aria-label={`${label}, ${name}`} aria-describedby={describedBy} aria-invalid={invalid || undefined} placeholder={name} value={shown} onChange={(e) => onChange(set(e.target.value.replace(/\D/g, "")))} />
  );
  return (
    <div className={s.grid} role="group" aria-label={label}>
      {field("rows", rows.trim(), (t) => (t === "" && columns.trim() === "" ? "" : `${t},${columns.trim()}`), true)}
      <span aria-hidden="true">×</span>
      {field("columns", columns.trim(), (t) => (t === "" && rows.trim() === "" ? "" : `${rows.trim()},${t}`))}
    </div>
  );
}

/** One setting as its kind draws it, in the row of its kind: a switch is one line, beside its label; a slider, a menu and a
    field have their label over them, 4 px from it and padded alike above and below, so the label belongs to what is under it. */
function SettingRow({ param: p, value, onChange, channels, calibration, note, standard, off }: { param: Param; value: unknown; onChange: (v: unknown) => void; channels: ChannelInfo[] | null; calibration?: Calibration | null; note?: string; standard?: unknown; off?: string }) {
  const id = `setting-${p.name}`;
  if (p.kind === "number" || p.kind === "integer") {
    const v = typeof value === "number" ? value : Number(p.default ?? 0);
    const [lo, hi] = bounds(p, v);
    return (
      <div className={s.stack}>
        <Slider id={id} label={p.label} heading={p.label} help={p.help} value={v} onChange={onChange} min={lo} max={hi} limits={limitsOf(p)} open={openOf(p)} step={p.step} unit={p.unit ? shownUnits(p.unit) : p.unit} acceptWord={(word, n) => wordInRow(p.unit, p.unit ? shownUnits(p.unit) : p.unit, word, n, calibration)} integer={p.kind === "integer"} off={off} zeroLabel={zeroLabelOf(p)} />
      </div>
    );
  }
  if (p.kind === "boolean") {
    return (
      <Field label={p.label} help={p.help} htmlFor={id} note={off ?? note}>
        <Switch id={id} label={p.label} checked={!off && Boolean(value)} onChange={onChange} disabled={!!off} />
      </Field>
    );
  }
  if (p.kind === "choice") return <div className={s.stack}><ChoiceRow param={p} value={value} onChange={onChange} note={note} /></div>;
  if (p.kind === "channel") return <div className={s.stack}><ChannelRow param={p} value={value} onChange={onChange} channels={channels} note={note} /></div>;
  const problem = settingProblem(p, value);
  const hint = placeholderOf(p);
  return (
    <div className={s.stack}>
      {/* windows lie along z: in pixels (slices) on a stack that records no z-step, as the run measures them (r14 ood L4) */}
      <Field label={p.label} help={p.kind === "windows" ? shownUnits(p.help) : p.help} inline={false} htmlFor={id} note={note}>
        {/* one click back only to windows fitted to the stacks; the catalog's own may lie past a shallow stack */}
        {p.kind === "windows" ? <WindowsInput id={id} value={value} onChange={onChange} standard={standard} /> : p.name === TILE_GRID ? <GridInput id={id} label={p.label} value={value} onChange={onChange} invalid={!!problem} /> : <TextInput id={id} value={String(value ?? "")} onChange={onChange} placeholder={hint && shownUnits(hint)} aria-invalid={!!problem} />}
      </Field>
      {problem && (
        <p className={s.problem} role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
