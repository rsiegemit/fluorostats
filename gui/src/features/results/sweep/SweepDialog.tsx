import { useId, useState } from "react";
import type { Analysis, Param } from "@/api/types";
import { Button, Dialog, Field, Notice, Select, TextInput } from "@/components";
import { listValues, parseValues, settingValue, sweepable, valueText } from "./sweepModel";
import s from "./Sweep.module.css";

export const SWEEP_TITLE = "Repeat at other values…";

interface Props {
  analysis: Analysis | undefined;
  /** The run's (or the experiment's) manifest, for each setting's present value. */
  resolved: unknown;
  /** "this run" or "the experiment": what the present value is of. */
  of: string;
  onClose: () => void;
  /** Start the runs; a refusal comes back as an Error and is shown. */
  onStart: (setting: string, values: number[]) => Promise<void>;
}

const runs = (n: number) => `${n} linked run${n === 1 ? "" : "s"}`;

/** The line under the values: the present value and what Start will run, or why the values cannot be run. */
function noteText(text: string, error: string | null, of: string, current: number | null, fresh: number[], unit: string): string {
  if (text.trim() && error) return error;
  const starts = fresh.length ? `this starts ${runs(fresh.length)}, at ${listValues(fresh)}${unit}.` : "";
  if (current === null) return starts ? `${starts[0]!.toUpperCase()}${starts.slice(1)}` : "";
  return `${of[0]!.toUpperCase()}${of.slice(1)} uses ${valueText(current)}${unit}${starts ? `; ${starts}` : "."}`;
}

/** Choose one number setting and a list of values: one linked run per value, same conditions and stacks. */
export function SweepDialog({ analysis, resolved, of, onClose, onStart }: Props) {
  const params = sweepable(analysis);
  const [setting, setSetting] = useState(params.find((p) => !p.advanced)?.name ?? params[0]?.name ?? "");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const param = params.find((p) => p.name === setting);
  const current = param ? settingValue(resolved, param) : null;
  const parsed = parseValues(text);
  const fresh = parsed.values.filter((v) => v !== current);
  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      await onStart(setting, fresh);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const footer = (
    <>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" loading={busy} disabled={!fresh.length || !!parsed.error} onClick={() => void start()}>
        {fresh.length ? `Start ${fresh.length} run${fresh.length === 1 ? "" : "s"}` : "Start"}
      </Button>
    </>
  );
  const note = noteText(text, parsed.error, of, current, fresh, param?.unit ? ` ${param.unit}` : "");
  return (
    <Dialog title="Repeat at other values" subtitle="Each value runs the same conditions and stacks again, changing only this setting, so you can see whether the conclusion depends on it." onClose={onClose} footer={footer}>
      {params.length === 0 ? (
        <Notice title="Nothing to vary">This analysis has no number setting to repeat it at.</Notice>
      ) : (
        <SweepForm params={params} setting={setting} onSetting={setSetting} text={text} onText={setText} current={current} invalid={!!parsed.error && text.trim() !== ""} note={note} error={error} />
      )}
    </Dialog>
  );
}

interface FormProps {
  params: Param[];
  setting: string;
  onSetting: (name: string) => void;
  text: string;
  onText: (text: string) => void;
  current: number | null;
  invalid: boolean;
  note: string;
  error: string | null;
}

function SweepForm({ params, setting, onSetting, text, onText, current, invalid, note, error }: FormProps) {
  const id = useId();
  const example = current !== null ? `e.g. ${valueText(current * 0.8)}, ${valueText(current)}, ${valueText(current * 1.3)}` : "e.g. 1, 2, 3";
  return (
    <div className={s.form}>
      <Field label="Setting" htmlFor={`${id}-setting`}>
        <Select id={`${id}-setting`} value={setting} onChange={(e) => onSetting(e.target.value)}>
          {params.map((p) => (
            <option key={p.name} value={p.name}>
              {p.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Values" htmlFor={`${id}-values`} help="Numbers separated by commas or spaces.">
        <TextInput id={`${id}-values`} value={text} onChange={onText} placeholder={example} aria-invalid={invalid} />
      </Field>
      <p className={s.note} aria-live="polite">
        {note}
      </p>
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
