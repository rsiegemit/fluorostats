import { useEffect, useState } from "react";
import { useCommandCatalog, usePalette, useTable } from "@/api/hooks";
import type { ChannelInfo, Command, CommandId, Table, Variant } from "@/api/types";
import { Button, Dialog, Field, Notice, SettingsForm, Skeleton, TextInput, settingProblems, valuesToSend, type SettingValues } from "@/components";
import { basename, dirname } from "@/lib/format";
import { defaultOutput, formParams, groupColumnOf, initialValues, jobLabel, joinKeys, missingColumns, orderStart, sharedColumns, tableContext } from "./commandModel";
import { FileSetting } from "./FileSetting";
import { useSubmitCommand } from "./useSubmitCommand";
import { VariantPicker } from "./VariantPicker";
import s from "./Commands.module.css";

export interface CommandDialogProps {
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
}

/** Set up one table or stack command and run it as a job; its results open in Results. */
export function CommandDialog(props: CommandDialogProps) {
  const catalog = useCommandCatalog();
  const cmd = catalog.data?.find((c) => c.id === props.command);
  const table = useTable(cmd?.input === "table" ? props.input : null);
  if (cmd && (cmd.input !== "table" || table.data)) return <CommandForm {...props} cmd={cmd} table={table.data ?? null} />;
  const failed = catalog.error ?? table.error;
  return (
    <Dialog title={cmd?.title ?? "Loading…"} onClose={props.onClose}>
      {failed ? (
        <Notice tone="error" title={`${basename(props.input)} could not be read`}>
          {failed.message}
        </Notice>
      ) : (
        <Skeleton height={160} />
      )}
    </Dialog>
  );
}

/** A form's values: they start at the catalog's defaults, and an order follows the groups of the group column chosen. */
function useCommandValues(cmd: Command, table: Table | null, variant: Variant | null, given?: SettingValues) {
  const columns = table?.columns ?? [];
  const groupsOf = (v: SettingValues) => (table ? tableContext(table, groupColumnOf(cmd, v, columns)).groups : []);
  const start = (vt: Variant | null) => initialValues(cmd, vt, columns, given, groupsOf(given ?? {}));
  const [values, setValues] = useState(() => start(variant));
  const change = (name: string, v: unknown) =>
    setValues((x) => {
      const next = { ...x, [name]: v };
      return name === "group" ? { ...next, ...orderStart(cmd, groupsOf(next)) } : next;
    });
  return { values, change, reset: (vt: Variant | null) => setValues(start(vt)) };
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

function CommandForm({ cmd, table, input, onClose, given, channels, variant: startVariant }: CommandDialogProps & { cmd: Command; table: Table | null }) {
  const columns = table?.columns ?? [];
  const [variantId, setVariantId] = useState<string | null>(cmd.variants.find((v) => v.id === startVariant)?.id ?? cmd.variants[0]?.id ?? null);
  const variant = cmd.variants.find((v) => v.id === variantId) ?? null;
  const { values, change, reset } = useCommandValues(cmd, table, variant, given);
  const [output, setOutput] = useState(() => defaultOutput(cmd.id, input, variantId));
  const palette = usePalette().data ?? [];
  const { submit, submitting, error } = useSubmitCommand(onClose);
  const shared = useJoinColumns(cmd, table, values, change);
  const params = formParams(cmd, variant).filter((p) => p.name !== "keys" || shared);
  const context = { table: table ? { ...tableContext(table, groupColumnOf(cmd, values, columns)), ...(shared && { columns: shared }) } : undefined, palette };
  const problems = [...missingColumns(params, values, variant, columns), ...settingProblems(params, values)];
  const chooseVariant = (id: string) => {
    setVariantId(id);
    reset(cmd.variants.find((v) => v.id === id) ?? null);
    setOutput(defaultOutput(cmd.id, input, id));
  };
  const run = () =>
    void submit({
      kind: cmd.id,
      label: jobLabel(cmd, input, variant),
      input_file: input,
      variant: variantId,
      params: valuesToSend(params, values),
      output_dir: output.trim() || null,
    });
  const footer = <RunFooter problems={problems} submitting={submitting} onClose={onClose} onRun={run} />;
  return (
    <Dialog wide title={cmd.title} subtitle={`${cmd.summary} On ${basename(input)}.`} onClose={onClose} footer={footer}>
      {variant && <VariantPicker variants={cmd.variants} value={variant.id} onChange={chooseVariant} />}
      {params
        .filter((p) => p.kind === "file" || p.kind === "table")
        .map((p) => (
          <FileSetting key={p.name} param={p} value={values[p.name]} onChange={(v) => change(p.name, v)} start={dirname(input)} />
        ))}
      <SettingsForm params={params.filter((p) => p.kind !== "file" && p.kind !== "table")} values={values} onChange={change} channels={channels} context={context} />
      <div className={s.output}>
        <Field label="Output folder" help="A new folder for this run's files; if it already holds files, a free name beside it is used." htmlFor="command-output" inline={false}>
          <TextInput id="command-output" value={output} onChange={setOutput} />
        </Field>
      </div>
      {error && (
        <Notice tone="error" title="The run did not start">
          {error}
        </Notice>
      )}
    </Dialog>
  );
}

/** Cancel and Run, and beside them what to fix before Run can start. */
function RunFooter({ problems, submitting, onClose, onRun }: { problems: string[]; submitting: boolean; onClose: () => void; onRun: () => void }) {
  return (
    <>
      {problems.length > 0 && (
        <div className={s.problems}>
          <Notice>{problems.join(" ")}</Notice>
        </div>
      )}
      <Button variant="quiet" onClick={onClose}>
        Cancel
      </Button>
      <Button variant="primary" loading={submitting} disabled={problems.length > 0} onClick={onRun}>
        Run
      </Button>
    </>
  );
}
