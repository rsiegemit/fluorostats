import clsx from "clsx";
import { useState, type DragEvent } from "react";
import { ArrowDown, ArrowUp, CircleAlert, FolderSearch, Plus, Trash2, X } from "lucide-react";
import { Button, IconButton, Segmented } from "@/components";
import { basename, dirname } from "@/lib/format";
import { FolderPicker } from "@/features/library/FolderPicker";
import { DRAG_TYPE } from "@/features/library/libraryModel";
import { isBlankName } from "./fill";
import { type Action, type Condition, conditionSummary, type Role, stemOf } from "./model";
import type { MappedProblem } from "./problems";
import { seriesVar } from "./colors";
import s from "./ConditionBlock.module.css";

interface ConditionBlockProps {
  condition: Condition;
  index: number;
  count: number;
  dispatch: (a: Action) => void;
  problems: MappedProblem[];
  usesBlanks: boolean;
  usesExtras: boolean;
  /** Where pickers start when the condition has no stacks yet. */
  startFolder: string | null;
}

const droppedPath = (ev: DragEvent) => ev.dataTransfer.getData(DRAG_TYPE) || null;
const accepts = (ev: DragEvent) => Array.from(ev.dataTransfer.types).includes(DRAG_TYPE);

/** One condition of the experiment: its colour, name, blank and stacks. */
export function ConditionBlock({ condition: c, index, count, dispatch, problems, usesBlanks, usesExtras, startFolder }: ConditionBlockProps) {
  const [picker, setPicker] = useState<"stacks" | "blank" | null>(null);
  const [over, setOver] = useState<"block" | "blank" | null>(null);
  const here = c.stacks[0]?.path ?? c.blanks[0];
  const start = here ? dirname(here) : startFolder;

  const general = problems.filter((p) => !p.stackIds.length && !p.blank);
  const blankProblems = problems.filter((p) => p.blank);
  const stackProblems = (id: string) => problems.filter((p) => p.stackIds.includes(id));

  const dragOver = (zone: "block" | "blank") => (ev: DragEvent) => {
    if (!accepts(ev)) return;
    ev.preventDefault();
    ev.stopPropagation();
    ev.dataTransfer.dropEffect = "copy";
    setOver(zone);
  };
  const drop = (zone: "block" | "blank") => (ev: DragEvent) => {
    const path = droppedPath(ev);
    setOver(null);
    if (!path) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (usesBlanks && (zone === "blank" || (isBlankName(path) && !c.blanks.length))) dispatch({ type: "addBlank", id: c.id, path });
    else dispatch({ type: "addStacks", id: c.id, paths: [path] });
  };

  return (
    <section
      className={clsx(s.block, over === "block" && s.over)}
      aria-label={`Condition ${c.name || index + 1}`}
      onDragOver={dragOver("block")}
      onDragLeave={(ev) => {
        if (!ev.currentTarget.contains(ev.relatedTarget as Node)) setOver(null);
      }}
      onDrop={drop("block")}
    >
      <header className={s.head}>
        <span className={s.swatch} style={{ background: seriesVar(c.color) }} aria-hidden="true" />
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

      {general.map((p) => (
        <p key={p.text} className={s.problem} role="alert">
          <CircleAlert size={13} strokeWidth={1.75} aria-hidden="true" />
          {p.text}
        </p>
      ))}

      {usesBlanks && (
        <div
          className={clsx(s.blankRow, over === "blank" && s.overBlank, blankProblems.length > 0 && s.rowError)}
          onDragOver={dragOver("blank")}
          onDragLeave={() => setOver("block")}
          onDrop={drop("blank")}
        >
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
          <Button size="sm" variant="ghost" icon={<FolderSearch size={14} strokeWidth={1.75} />} onClick={() => setPicker(picker === "blank" ? null : "blank")}>
            {c.blanks.length ? "Add blank" : "Choose blank"}
          </Button>
          {blankProblems.map((p) => (
            <p key={p.text} className={clsx(s.problem, s.full)} role="alert">
              <CircleAlert size={13} strokeWidth={1.75} aria-hidden="true" />
              {p.text}
            </p>
          ))}
        </div>
      )}
      {picker === "blank" && (
        <div className={s.pickerWrap}>
          <FolderPicker
            title={`Blank for ${c.name || "this condition"}`}
            start={start}
            mode={{
              kind: "stack",
              onPick: (path) => {
                dispatch({ type: "addBlank", id: c.id, path });
                setPicker(null);
              },
            }}
            onCancel={() => setPicker(null)}
          />
        </div>
      )}

      {c.stacks.length > 0 && (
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
            {c.stacks.map((st, i) => {
              const errs = stackProblems(st.id);
              const label = st.label ?? `${c.name} ${stemOf(st.path)}`.trim();
              return (
                <StackRows
                  key={st.id}
                  n={i + 1}
                  label={label}
                  path={st.path}
                  role={st.role}
                  suggestion={usesExtras ? st.suggestion : null}
                  errors={errs.map((p) => p.text)}
                  usesExtras={usesExtras}
                  onLabel={(v) => dispatch({ type: "setLabel", id: c.id, stackId: st.id, label: v })}
                  onRole={(role) => dispatch({ type: "setRole", id: c.id, stackId: st.id, role })}
                  onKeep={() => dispatch({ type: "dismissSuggestion", id: c.id, stackId: st.id })}
                  onRemove={() => dispatch({ type: "removeStack", id: c.id, stackId: st.id })}
                />
              );
            })}
          </tbody>
        </table>
      )}

      <div className={s.addRow}>
        <Button size="sm" variant="ghost" icon={<Plus size={14} strokeWidth={1.75} />} onClick={() => setPicker(picker === "stacks" ? null : "stacks")} aria-expanded={picker === "stacks"}>
          Add stacks
        </Button>
        <span className={s.dropHint}>or drag stacks here from the library</span>
      </div>
      {picker === "stacks" && (
        <div className={s.pickerWrap}>
          <FolderPicker
            title={`Add stacks to ${c.name || "this condition"}`}
            start={start}
            mode={{
              kind: "stacks",
              onPick: (paths) => {
                dispatch({ type: "addStacks", id: c.id, paths });
                setPicker(null);
              },
            }}
            onCancel={() => setPicker(null)}
          />
        </div>
      )}
    </section>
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
