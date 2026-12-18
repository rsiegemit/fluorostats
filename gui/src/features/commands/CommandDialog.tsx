import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useAnalyses, useCommandCatalog, useFiles, useJobs, usePalette, useRun, useTable } from "@/api/hooks";
import type { AnalysisId, ChannelInfo, Command, CommandId, Param, Table, Variant } from "@/api/types";
import { Button, Dialog, Field, Notice, Segmented, SettingsForm, Skeleton, needsMet, settingProblems, shownParams, valuesToSend, type SettingValues } from "@/components";
import { pickerLabels, ROLE_WORDS } from "@/features/results/columnNames";
import { isAnalysisId, toolOfTable } from "@/lib/analyses";
import { metricInfo } from "@/lib/metrics";
import { useFileLabels } from "@/features/results/hooks";
import { basename, dirname } from "@/lib/format";
import { splitItems } from "@/lib/listItems";
import { baseFirstNote, censoredNote, colourColumnOf, commandHeading, drawableVariants, emptyGroups, figureLook, emptyGroupsNote, followMeasures, formFields, formParams, groupAxis, groupColumnOf, shownLabels, guessGroupColumn, initialValues, jobLabel, joinKeys, listedMeasures, referenceStart, leavesExtraOut, missingColumns, orderStart, rejectedOut, rowFilterStart, runColorsStart, secondaryTested, sharedColumns, tableContext, tableName, trendGiven, untickedNote, withoutGroups, type ParentRun } from "./commandModel";
import { errorInWords } from "@/features/jobs/jobModel";
import { useRunLabel } from "@/features/jobs/runLabel";
import { FolderPicker } from "@/features/library/FolderPicker";
import { FileSetting } from "./FileSetting";
import { useSubmitCommand } from "./useSubmitCommand";
import { DataFolderAsk } from "./DataFolderAsk";
import { VariantPicker } from "./VariantPicker";
import { FigurePreview, PREVIEWED } from "./FigurePreview";
import s from "./Commands.module.css";
import { RUNS_FOLDER } from "@/lib/copy";
import { APP_NAME } from "@/lib/appName";
import { FolderSearch } from "lucide-react";
import { ICON } from "@/components/icon";
import { PLACEHOLDER } from "@/features/results/chartMargins";

/** A run of this app (e.g. a run being scored) by its own name, not its folder's; undefined for any other input. */
function useRunName(input: string): string | undefined {
  const runLabel = useRunLabel();
  const job = useJobs().data?.find((j) => j.output_dir === input);
  return job ? runLabel(job).title : undefined;
}

interface CommandDialogProps {
  command: CommandId;
  /** The table or stack it runs on. */
  input: string;
  onClose: () => void;
  /** Starting values the caller knows, e.g. the 3D view's camera. */
  given?: SettingValues;
  /** The figure kind (or other variant) to start on; default the first. */
  variant?: string;
  /** The open stack's channels, for a stack command's channel settings. */
  channels?: ChannelInfo[];
  /** The run whose table this is: its folder (the side run is written beside it) and its control (a trend starts there). */
  run?: ParentRun;
  /** Where a second input's browser starts (default: the input's folder), e.g. the data a run read. */
  browseFrom?: string;
  /** Drawn inside another dialog (the Make a figure sheet, which picks the kind): the form without its own
      dialog or kind control, its Cancel and Run in `footer` (null until that place is drawn). */
  embed?: { footer: HTMLElement | null; run?: string };
}

/** Set up one table or stack command and run it as a job; its results open in Results. */
export function CommandDialog(props: CommandDialogProps) {
  const catalog = useCommandCatalog();
  const cmd = catalog.data?.find((c) => c.id === props.command);
  const table = useTable(cmd?.input === "table" ? props.input : null);
  if (cmd && (cmd.input !== "table" || table.data)) return <CommandForm {...props} cmd={cmd} table={table.data ?? null} />;
  const failed = catalog.error ?? table.error;
  const body = failed ? (
    <Notice tone="error" title={`${basename(props.input)} could not be read`}>
      {failed.message}
    </Notice>
  ) : (
    <Skeleton height={PLACEHOLDER.command} />
  );
  if (props.embed) return body;
  return (
    <Dialog title={cmd?.title ?? "Loading…"} onClose={props.onClose}>
      {body}
    </Dialog>
  );
}

/** A form's values: they start at the catalog's defaults, and an order (and a figure's colours) follow the groups of the group column chosen. */
function useCommandValues(cmd: Command, table: Table | null, variant: Variant | null, asked?: SettingValues, parent?: ParentRun) {
  const columns = table?.columns ?? [];
  // a trend never starts ticked on a measure it would call unreliable (censored samples)
  const given = asked && trendGiven(table, asked, cmd.id);
  const control = parent?.control ?? null;
  // the groups the filters leave with a value: a group with none (no accepted fit) is never in the order
  const groupsOf = (v: SettingValues) => {
    if (!table) return [];
    const group = groupColumnOf(cmd, v, columns);
    const empty = emptyGroups(table, { ...v, group });
    return tableContext(table, group).groups.filter((g) => !empty.includes(g));
  };
  // what a figure's colours name: its groups, or a lollipop's labels
  const coloured = (v: SettingValues, vt: Variant | null) => {
    const column = colourColumnOf(cmd, vt, v, columns);
    return column === groupColumnOf(cmd, v, columns) ? groupsOf(v) : table ? tableContext(table, column).groups : [];
  };
  const colours = (v: SettingValues, vt: Variant | null) => runColorsStart(cmd, coloured(v, vt), parent);
  // a figure of another group column starts again from its groups: the run's colours, else the board's for their names
  const colorsOf = (v: SettingValues) => (cmd.id === "figure" ? { order: "", colors: "", ...colours(v, variant) } : {});
  // the control first in a trend; a figure in the run's colours; extra fields and rejected values left out of the tests, as the run's own tests do
  // a table with no column named like a group's: the likeliest one, said to be a guess for the user to check
  const guessed = table && cmd.column_defaults.group && !groupColumnOf(cmd, given ?? {}, columns) ? guessGroupColumn(table) : null;
  const filters = { ...(table ? rowFilterStart(cmd, table, given) : {}), ...(guessed ? { group: guessed } : {}) };
  const startGroups = groupsOf({ ...given, ...filters });
  const starts = (vt: Variant | null) => ({ ...orderStart(cmd, startGroups, control), ...referenceStart(cmd, startGroups, control), ...colours({ ...given, ...filters }, vt), ...filters, ...figureLook(cmd, given ?? {}, parent?.tool) });
  const start = (vt: Variant | null) => initialValues(cmd, vt, columns, given, [], starts(vt));
  const [values, setValues] = useState(() => start(variant));
  const change = (name: string, v: unknown) =>
    setValues((x) => {
      const next = table ? followMeasures(cmd, table, x, { ...x, [name]: v }, parent?.tool) : { ...x, [name]: v };
      if (name === "group") return { ...next, ...orderStart(cmd, groupsOf(next), control), ...colorsOf(next) };
      return name === "label" ? { ...next, ...colours(next, variant) } : next;
    });
  return { values, change, reset: (vt: Variant | null) => setValues(start(vt)), guessed, unticked: untickedNote(asked, given, table, cmd.id) };
}

/** Join's "Match rows on": the columns both tables have (null until the other table is read; undefined for
    another command). Choosing the other table keeps the keys both still have, else suggests the sample's name. */
function useJoinColumns(cmd: Command, table: Table | null, values: SettingValues, change: (name: string, v: unknown) => void) {
  const other = cmd.id === "join" && typeof values.other === "string" && values.other ? values.other : null;
  const second = useTable(other);
  const shared = table && second.data ? sharedColumns(table.columns, second.data.columns) : null;
  const key = shared ? JSON.stringify(shared) : "";
  useEffect(() => {
    if (!shared) return;
    const kept = (Array.isArray(values.keys) ? values.keys : []).filter((k) => shared.includes(k));
    change("keys", kept.length ? kept : joinKeys(shared));
    // key stands for shared by value; the keys are read once per other table
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return cmd.id === "join" ? shared : undefined;
}

/** A setting that is a second input (a file, table or folder), chosen in the library's browser. */
const isPath = (p: Param) => p.kind === "file" || p.kind === "table" || p.kind === "folder";

/** The analysis that wrote `input`: the run the dialog was opened from, else the record beside the table, else the
    table's file name. A file two analyses write (per_file.csv) is then named in its own analysis's words, as the
    Tables tab names it ("Per image" for a 2D run, never "Per stack") (r14 hc R1). */
function useTableTool(input: string, parent: ParentRun | undefined): AnalysisId | null {
  const byName = toolOfTable(input, useAnalyses().data);
  const own = parent?.tool ?? null;
  // the record is read only where the folder's listing shows one: a plain folder of tables has none to ask for
  const folder = own || byName ? null : dirname(input);
  const isRun = useFiles(folder).data?.kind === "run";
  const recorded = useRun(isRun ? folder : null).data?.tool;
  return own ?? byName ?? (isAnalysisId(recorded) ? recorded : null);
}

/** The dialog's title and subtitle: what the command does, on what. */
const headingOf = ({ title, summary }: { title: string; summary: string }, on: string) => ({ title, subtitle: `${summary} On ${on}.` });

/** The form's values as sent, without the groups its filters leave with no value, and what the dialog says about them. */
function leftOutGroups(cmd: Command, table: Table | null, values: SettingValues, groups: number) {
  const empty = table && (cmd.id === "stats" || cmd.id === "power") ? emptyGroups(table, { ...values, group: groupColumnOf(cmd, values, table.columns) }) : [];
  const sent = withoutGroups(values, empty);
  const left = typeof sent.order === "string" ? splitItems(sent.order).length : groups - empty.length;
  const censored = table && (cmd.id === "stats" || cmd.id === "power") ? censoredNote(table, { ...values, group: groupColumnOf(cmd, values, table.columns) }) : null;
  return { sent, leftOut: emptyGroupsNote(empty, values, left), censored };
}

function CommandForm({ cmd, table, input, onClose, given, channels, run: parent, variant: startVariant, browseFrom, embed }: CommandDialogProps & { cmd: Command; table: Table | null }) {
  const columns = table?.columns ?? [];
  const [variantId, setVariantId] = useState<string | null>(cmd.variants.find((v) => v.id === startVariant)?.id ?? cmd.variants[0]?.id ?? null);
  const variant = cmd.variants.find((v) => v.id === variantId) ?? null;
  const { values, change, reset, guessed, unticked } = useCommandValues(cmd, table, variant, given, parent);
  // empty: with the app's runs, never beside the run or table it reads (a folder the user opened)
  const [output, setOutput] = useState("");
  const { submit, submitting, error, ask, confirm, withRuns, dismiss } = useSubmitCommand(onClose);
  const inputName = useRunName(input);
  const shared = useJoinColumns(cmd, table, values, change);
  const params = formParams(cmd, variant).filter((p) => p.name !== "keys" || shared);
  const tool = useTableTool(input, parent);
  const files = useFileLabels(tool);
  // a measure is named alike in a pick list and a switch list ("Manual GT" in Agreement's two methods and in Also rank)
  const measureLabels = table ? Object.fromEntries(tableContext(table, null).numeric.map((c) => [c, metricInfo(c, tool).label])) : {};
  const columnLabels = shownLabels(columns, { ...measureLabels, ...pickerLabels(columns, tool) });
  const context = { table: table ? { ...tableContext(table, groupColumnOf(cmd, values, columns), parent?.leftOut), columnLabels, valueLabels: { role: ROLE_WORDS }, ...(shared && { columns: shared }) } : undefined, palette: usePalette().data ?? [] };
  const groups = context.table?.groups.length ?? 0;
  const { sent, leftOut, censored } = leftOutGroups(cmd, table, values, groups);
  const problems = [...missingColumns(params, values, variant, columns), ...settingProblems(params, values, { groups }), ...(leftOut.problem ? [leftOut.problem] : [])];
  const chooseVariant = (id: string) => {
    setVariantId(id);
    reset(cmd.variants.find((v) => v.id === id) ?? null);
  };
  const run = () =>
    void submit({
      kind: cmd.id,
      label: jobLabel(cmd, input, variant, valuesToSend(params, sent), columnLabels, inputName, files),
      input_file: input,
      variant: variantId,
      params: valuesToSend(params, secondaryTested(listedMeasures(params, groupAxis(cmd, sent, columnLabels), context.table))),
      output_dir: output.trim() || null,
    });
  // a refusal is said beside Run, where it is seen, never scrolled away under the settings (ud R6)
  const refusal = error ? errorInWords(error, cmd.params) : null;
  const footer = <RunFooter problems={problems} refusal={refusal} submitting={submitting} onClose={onClose} onRun={run} runLabel={embed?.run} />;
  const body = (
    <>
      {variant && !embed && <VariantPicker variants={drawableVariants(cmd, columns, variant.id)} value={variant.id} onChange={chooseVariant} />}
      {shownParams(params, values)
        .filter((p) => isPath(p) && !p.fixed)
        .map((p) => (
          <FileSetting key={p.name} param={p} folder={p.kind === "folder" || (!!p.folder_when && needsMet({ needs: p.folder_when }, values))} value={values[p.name]} onChange={(v) => change(p.name, v)} start={browseFrom ?? dirname(input)} exclude={input} />
        ))}
      <FormNotes values={values} notes={[guessed && values.group === guessed ? guessedNote(guessed) : null, baseFirstNote(values, parent?.control ?? null), leftOut.note, censored, unticked]} />
      {/* a forest plot or heatmap drawn live from the table, as the command will draw it, while it is set up */}
      {cmd.id === "figure" && variant && table && PREVIEWED.has(variant.id) && <FigurePreview kind={variant.id} table={table} values={values} />}
      <SettingsForm params={formFields(params, values).filter((p) => !isPath(p) && !p.fixed)} values={values} onChange={change} channels={channels} context={context} />
      <OutputField value={output} onChange={(v) => (setOutput(v), dismiss())} data={dirname(input)} />
      {ask && <DataFolderAsk text={ask} folder={basename(output.trim())} busy={submitting} onWrite={() => void confirm()} onKeep={() => (setOutput(""), void withRuns())} />}
    </>
  );
  if (embed) return <Embedded body={body} footer={footer} slot={embed.footer} />;
  return (
    <Dialog wide {...headingOf(commandHeading(cmd, values), inputName ?? tableName(input, files))} onClose={onClose} footer={footer}>
      {body}
    </Dialog>
  );
}

/** Said when the groups' column was guessed, for the user to check. */
const guessedNote = (column: string) =>
  `The groups are taken from “${column}”, the column that looks most like one: choose another under its setting if that is not what tells the samples apart.`;

/** A form drawn inside another dialog: its settings in place, its buttons in that dialog's footer `slot`. */
function Embedded({ body, footer, slot }: { body: ReactNode; footer: ReactNode; slot: HTMLElement | null }) {
  return (
    <>
      {body}
      {slot && createPortal(footer, slot)}
    </>
  );
}

/** What the dialog does unasked, one line each: extra fields, groups with no value, censored or rejected values left out. */
function FormNotes({ values, notes }: { values: SettingValues; notes: (string | null | undefined)[] }) {
  const lines = [...(leavesExtraOut(values) ? ["Extra fields are left out, as in the run's own tests (see “Only rows where”)."] : []), ...notes.flatMap((n) => (n ? [n] : [])), ...rejectedOut(values)];
  return lines.map((line) => (
    <p key={line} className={s.note}>
      {line}
    </p>
  ));
}

/** The output field's name, as Experiment names where a run is saved. */
const SAVE_IN = "Save in";

/** Where the run's files go: the runs folder (`RUNS_FOLDER`) or a folder chosen, with the very control Experiment's "Save in" has (design r3 R3-15). */
function OutputField({ value, onChange, data }: { value: string; onChange: (v: string) => void; data: string }) {
  const [picking, setPicking] = useState(false);
  // the picker opens under the field, in the dialog's scrolling body: brought into view, so its Save button shows
  const picker = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (picking) picker.current?.scrollIntoView?.({ block: "nearest" });
  }, [picking]);
  const folder = value.trim();
  return (
    <div>
      <Field label={SAVE_IN} help={`A new folder for this run's files is made in “${RUNS_FOLDER}”, or in a folder you choose; never in a data folder without asking.`}>
        <Segmented
          label="Save this run in"
          value={folder ? "folder" : "workspace"}
          onChange={(v) => (v === "workspace" ? onChange("") : setPicking(true))}
          options={[
            { value: "workspace", label: RUNS_FOLDER, title: `The folder ${APP_NAME} keeps every run in` },
            { value: "folder", label: "A folder…" },
          ]}
        />
      </Field>
      {folder && (
        <span className={s.outputRow}>
          <span className={s.outputPath} title={folder}>
            {basename(folder)}
          </span>
          <Button size="sm" variant="quiet" icon={<FolderSearch {...ICON} />} onClick={() => setPicking(true)} aria-label={`Change… ${SAVE_IN}`}>
            Change
          </Button>
        </span>
      )}
      {picking && (
        <div ref={picker}>
          <FolderPicker
            title="Save this run in"
            // the folder chosen, else where the chooser was last; never opened in the folder the table is read from
            start={value.trim() || null}
            mode={{ kind: "folder", action: SAVE_IN, data, onPick: (path) => (setPicking(false), onChange(path)) }}
            onCancel={() => setPicking(false)}
          />
        </div>
      )}
    </div>
  );
}

/** Cancel and Run, and beside them what to fix before Run can start. */
function RunFooter({ problems, refusal, submitting, onClose, onRun, runLabel = "Run" }: { problems: string[]; refusal: string | null; submitting: boolean; onClose: () => void; onRun: () => void; runLabel?: string }) {
  return (
    <>
      {problems.length > 0 && (
        <div className={s.problems}>
          <Notice live>{problems.join(" ")}</Notice>
        </div>
      )}
      {refusal && !problems.length && (
        <div className={s.problems}>
          <Notice tone="error" title="The run did not start" live>
            {refusal}
          </Notice>
        </div>
      )}
      <Button variant="quiet" onClick={onClose}>
        Cancel
      </Button>
      <Button variant="primary" loading={submitting} disabled={problems.length > 0} onClick={onRun}>
        {runLabel}
      </Button>
    </>
  );
}
