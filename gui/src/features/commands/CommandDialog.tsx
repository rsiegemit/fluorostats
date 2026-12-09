import { useState } from "react";
import { useCommandCatalog, usePalette, useTable } from "@/api/hooks";
import type { ChannelInfo, Command, CommandId, Table } from "@/api/types";
import { Button, Dialog, Field, Notice, SettingsForm, Skeleton, TextInput, valuesToSend, type SettingValues } from "@/components";
import { basename } from "@/lib/format";
import { defaultOutput, formParams, groupColumnOf, initialValues, jobLabel, tableContext } from "./commandModel";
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
  /** The open stack's channels, for a stack command's channel settings. */
  channels?: ChannelInfo[];
}

/** Set up one table or stack command and run it as a job; its results open in Results. */
export function CommandDialog(props: CommandDialogProps) {
  const catalog = useCommandCatalog();
  const cmd = catalog.data?.find((c) => c.id === props.command);
  const table = useTable(cmd?.input === "table" ? props.input : null);
  if (cmd && (cmd.input === "stack" || table.data)) return <CommandForm {...props} cmd={cmd} table={table.data ?? null} />;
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

function CommandForm({ cmd, table, input, onClose, given, channels }: CommandDialogProps & { cmd: Command; table: Table | null }) {
  const columns = table?.columns ?? [];
  const [variantId, setVariantId] = useState<string | null>(cmd.variants[0]?.id ?? null);
  const variant = cmd.variants.find((v) => v.id === variantId) ?? null;
  const [values, setValues] = useState(() => initialValues(cmd, variant, columns, given));
  const [output, setOutput] = useState(() => defaultOutput(cmd.id, input, variantId));
  const palette = usePalette().data ?? [];
  const { submit, submitting, error } = useSubmitCommand(onClose);
  const params = formParams(cmd, variant);
  const context = { table: table ? tableContext(table, groupColumnOf(cmd, values, columns)) : undefined, palette };

  const chooseVariant = (id: string) => {
    setVariantId(id);
    setValues(initialValues(cmd, cmd.variants.find((v) => v.id === id) ?? null, columns, given));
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

  const footer = (
    <>
      <Button variant="ghost" onClick={onClose}>
        Cancel
      </Button>
      <Button variant="primary" loading={submitting} onClick={run}>
        Run
      </Button>
    </>
  );
  return (
    <Dialog wide title={cmd.title} subtitle={`${cmd.summary} On ${basename(input)}.`} onClose={onClose} footer={footer}>
      {variant && <VariantPicker variants={cmd.variants} value={variant.id} onChange={chooseVariant} />}
      <SettingsForm params={params} values={values} onChange={(name, v) => setValues((x) => ({ ...x, [name]: v }))} channels={channels} context={context} />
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
