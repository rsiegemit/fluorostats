import clsx from "clsx";
import { useState } from "react";
import { ArrowDown, ArrowUp, CircleAlert, FolderSearch, Plus, Trash2, X } from "lucide-react";
import { Button, IconButton, Segmented } from "@/components";
import { basename, dirname } from "@/lib/format";
import { FolderPicker } from "@/features/library/FolderPicker";
import { type Action, type Condition, conditionSummary, type Role, stackLabel } from "./model";
import type { MappedProblem } from "./problems";
import { SERIES_COUNT, seriesVar } from "@/lib/color";
import { type ConditionDrop, useConditionDrop } from "./useConditionDrop";
import s from "./ConditionBlock.module.css";

interface ConditionBlockProps {
  condition: Condition;
  index: number;
  count: number;
  dispatch: (a: Action) => void;
  problems: MappedProblem[];
  usesBlanks: boolean;
  usesExtras: boolean;
  /** The analysis draws each condition in its colour (the manifest group's `color`), so it can be chosen. */
  colorable: boolean;
  /** Where pickers start when the condition has no stacks yet. */
  startFolder: string | null;
}

/** One condition of the experiment: its colour, name, blank and stacks. */
export function ConditionBlock({ condition: c, index, count, dispatch, problems, usesBlanks, usesExtras, colorable, startFolder }: ConditionBlockProps) {
  const [picker, setPicker] = useState<"stacks" | "blank" | null>(null);
  const zones = useConditionDrop(c, usesBlanks, dispatch);
  const here = c.stacks[0]?.path ?? c.blanks[0];
  const start = here ? dirname(here) : startFolder;

  const general = problems.filter((p) => !p.stackIds.length && !p.blank);
  const blankProblems = problems.filter((p) => p.blank);

  return (
    <section className={clsx(s.block, zones.over === "block" && s.over)} aria-label={`Condition ${c.name || index + 1}`} {...zones.block}>
      <ConditionHead condition={c} index={index} count={count} dispatch={dispatch} usesBlanks={usesBlanks} usesExtras={usesExtras} colorable={colorable} />

      {general.map((p) => (
        <ProblemLine key={p.text} text={p.text} />
      ))}

      {usesBlanks && (
        <BlankRow
          condition={c}
          dispatch={dispatch}
          problems={blankProblems}
          zones={zones}
          onChoose={() => setPicker(picker === "blank" ? null : "blank")}
        />
      )}
      {picker === "blank" && <BlankPicker condition={c} dispatch={dispatch} start={start} onClose={() => setPicker(null)} />}

      {c.stacks.length > 0 && <StackTable condition={c} dispatch={dispatch} problems={problems} usesExtras={usesExtras} />}

      <div className={s.addRow}>
        <Button size="sm" variant="ghost" icon={<Plus size={14} strokeWidth={1.75} />} onClick={() => setPicker(picker === "stacks" ? null : "stacks")} aria-expanded={picker === "stacks"}>
          Add stacks
        </Button>
        <span className={s.dropHint}>or drag stacks here from the library</span>
      </div>
      {picker === "stacks" && <StacksPicker condition={c} dispatch={dispatch} start={start} onClose={() => setPicker(null)} />}
    </section>
  );
}

type ConditionPart = Pick<ConditionBlockProps, "condition" | "dispatch">;

/** The condition's colour: a swatch, or (when the analysis draws conditions in their colours) a choice of the colour-blind-safe series. */
function ColorSwatch({ condition: c, dispatch, colorable }: ConditionPart & Pick<ConditionBlockProps, "colorable">) {
  const [open, setOpen] = useState(false);
  if (!colorable) return <span className={s.swatch} style={{ background: seriesVar(c.color) }} aria-hidden="true" />;
  return (
    <span className={s.colorPick}>
      <button
        type="button"
        className={clsx(s.swatch, s.swatchButton)}
        style={{ background: seriesVar(c.color) }}
        aria-label={`Colour of ${c.name || "this condition"}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      {open && (
        <span className={s.colors} role="radiogroup" aria-label={`Colour of ${c.name || "this condition"}`} onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
          {Array.from({ length: SERIES_COUNT }, (_, i) => (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={c.color === i}
              aria-label={`Colour ${i + 1}`}
              className={clsx(s.swatch, s.swatchButton, c.color === i && s.swatchOn)}
              style={{ background: seriesVar(i) }}
              onClick={() => {
                dispatch({ type: "setColor", id: c.id, color: i });
                setOpen(false);
              }}
            />
          ))}
        </span>
      )}
    </span>
  );
}

/** The condition's colour, name and summary, with move and remove. */
function ConditionHead({ condition: c, index, count, dispatch, usesBlanks, usesExtras, colorable }: ConditionPart & Pick<ConditionBlockProps, "index" | "count" | "usesBlanks" | "usesExtras" | "colorable">) {
  return (
    <header className={s.head}>
      <ColorSwatch condition={c} dispatch={dispatch} colorable={colorable} />
      <input
        className={clsx(s.name, !c.name.trim() && s.invalid)}
        value={c.name}
        placeholder="Name this condition"
        aria-label="Condition name"
        aria-invalid={!c.name.trim() || undefined}
        onChange={(ev) => dispatch({ type: "renameCondition", id: c.id, name: ev.target.value })}
      />
      <span className={s.summary}>{conditionSummary(c, { blanks: usesBlanks, extras: usesExtras })}</span>
      <span className={s.tools}>
        <IconButton size="sm" label="Move up" icon={<ArrowUp size={14} strokeWidth={1.75} />} disabled={index === 0} onClick={() => dispatch({ type: "moveCondition", id: c.id, delta: -1 })} />
        <IconButton
          size="sm"
          label="Move down"
          icon={<ArrowDown size={14} strokeWidth={1.75} />}
          disabled={index === count - 1}
          onClick={() => dispatch({ type: "moveCondition", id: c.id, delta: 1 })}
        />
        <IconButton size="sm" label={`Remove ${c.name || "condition"}`} icon={<Trash2 size={14} strokeWidth={1.75} />} onClick={() => dispatch({ type: "removeCondition", id: c.id })} />
      </span>
    </header>
  );
}

function ProblemLine({ text, full }: { text: string; full?: boolean }) {
  return (
    <p className={clsx(s.problem, full && s.full)} role="alert">
      <CircleAlert size={13} strokeWidth={1.75} aria-hidden="true" />
      {text}
    </p>
  );
}

interface BlankRowProps extends ConditionPart {
  problems: MappedProblem[];
  zones: ConditionDrop;
  onChoose: () => void;
}

/** The condition's blank (a no-dye stack): a drop target with its chips and a chooser. */
function BlankRow({ condition: c, dispatch, problems, zones, onChoose }: BlankRowProps) {
  return (
    <div className={clsx(s.blankRow, zones.over === "blank" && s.overBlank, problems.length > 0 && s.rowError)} {...zones.blank}>
      <span className={s.rowLabel}>Blank</span>
      <span className={s.blanks}>
        {c.blanks.length === 0 && <span className={s.placeholder}>No blank. Drop a no-dye stack here or choose one.</span>}
        {c.blanks.map((b) => (
          <span key={b} className={s.chip} title={b}>
            {basename(b)}
            <button type="button" className={s.chipX} aria-label={`Remove blank ${basename(b)}`} onClick={() => dispatch({ type: "removeBlank", id: c.id, path: b })}>
              <X size={12} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </span>
        ))}
      </span>
      <Button size="sm" variant="ghost" icon={<FolderSearch size={14} strokeWidth={1.75} />} onClick={onChoose}>
        {c.blanks.length ? "Add blank" : "Choose blank"}
      </Button>
      {problems.map((p) => (
        <ProblemLine key={p.text} text={p.text} full />
      ))}
    </div>
  );
}

interface ConditionPickerProps extends ConditionPart {
  start: string | null;
  onClose: () => void;
}

function BlankPicker({ condition: c, dispatch, start, onClose }: ConditionPickerProps) {
  return (
    <div className={s.pickerWrap}>
      <FolderPicker
        title={`Blank for ${c.name || "this condition"}`}
        start={start}
        mode={{
          kind: "stack",
          onPick: (path) => {
            dispatch({ type: "addBlank", id: c.id, path });
            onClose();
          },
        }}
        onCancel={onClose}
      />
    </div>
  );
}

function StacksPicker({ condition: c, dispatch, start, onClose }: ConditionPickerProps) {
  return (
    <div className={s.pickerWrap}>
      <FolderPicker
        title={`Add stacks to ${c.name || "this condition"}`}
        start={start}
        mode={{
          kind: "stacks",
          onPick: (paths) => {
            dispatch({ type: "addStacks", id: c.id, paths });
            onClose();
          },
        }}
        onCancel={onClose}
      />
    </div>
  );
}

/** The condition's stacks as rows: label, file, and (when the analysis has them) role. */
function StackTable({ condition: c, dispatch, problems, usesExtras }: ConditionPart & Pick<ConditionBlockProps, "problems" | "usesExtras">) {
  return (
    <table className={s.table}>
      <thead>
        <tr>
          <th className={s.numCol} scope="col">
            <span className="visually-hidden">Number</span>
          </th>
          <th className={s.labelCol} scope="col">
            Label
          </th>
          <th scope="col">File</th>
          {usesExtras && (
            <th className={s.roleCol} scope="col">
              Role
            </th>
          )}
          <th className={s.endCol} scope="col">
            <span className="visually-hidden">Remove</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {c.stacks.map((st, i) => (
          <StackRows
            key={st.id}
            n={i + 1}
            label={stackLabel(c, st)}
            path={st.path}
            role={st.role}
            suggestion={usesExtras ? st.suggestion : null}
            errors={problems.filter((p) => p.stackIds.includes(st.id)).map((p) => p.text)}
            usesExtras={usesExtras}
            onLabel={(v) => dispatch({ type: "setLabel", id: c.id, stackId: st.id, label: v })}
            onRole={(role) => dispatch({ type: "setRole", id: c.id, stackId: st.id, role })}
            onKeep={() => dispatch({ type: "dismissSuggestion", id: c.id, stackId: st.id })}
            onRemove={() => dispatch({ type: "removeStack", id: c.id, stackId: st.id })}
          />
        ))}
      </tbody>
    </table>
  );
}

interface StackRowsProps {
  n: number;
  label: string;
  path: string;
  role: Role;
  suggestion: string | null;
  errors: string[];
  usesExtras: boolean;
  onLabel: (v: string) => void;
  onRole: (r: Role) => void;
  onKeep: () => void;
  onRemove: () => void;
}

function StackRows({ n, label, path, role, suggestion, errors, usesExtras, onLabel, onRole, onKeep, onRemove }: StackRowsProps) {
  const cols = usesExtras ? 5 : 4;
  return (
    <>
      <tr className={clsx(s.stack, errors.length > 0 && s.rowError, usesExtras && role === "aux" && s.aux)}>
        <td className={s.num}>{n}</td>
        <td>
          <input className={s.label} value={label} aria-label={`Label for ${basename(path)}`} onChange={(ev) => onLabel(ev.target.value)} />
        </td>
        <td className={s.file} title={path}>
          {basename(path)}
        </td>
        {usesExtras && (
          <td>
            <Segmented
              size="sm"
              label={`Role of ${basename(path)}`}
              value={role}
              onChange={onRole}
              options={[
                { value: "primary", label: "Primary", title: "A sample: counts in the condition's statistics" },
                { value: "aux", label: "Extra", title: "Analysed and shown, left out of the statistics" },
              ]}
            />
          </td>
        )}
        <td className={s.endCol}>
          <IconButton size="sm" label={`Remove ${basename(path)}`} icon={<X size={14} strokeWidth={1.75} />} onClick={onRemove} />
        </td>
      </tr>
      {suggestion && (
        <tr className={s.suggestRow}>
          <td />
          <td colSpan={cols - 1}>
            <span className={s.suggest}>
              {suggestion}
              <Button size="sm" variant="secondary" onClick={() => onRole("aux")}>
                Mark as extra
              </Button>
              <Button size="sm" variant="ghost" onClick={onKeep}>
                Keep as sample
              </Button>
            </span>
          </td>
        </tr>
      )}
      {errors.map((e) => (
        <tr key={e} className={s.errorRow}>
          <td />
          <td colSpan={cols - 1}>
            <span className={s.problem} role="alert">
              <CircleAlert size={13} strokeWidth={1.75} aria-hidden="true" />
              {e}
            </span>
          </td>
        </tr>
      ))}
    </>
  );
}
