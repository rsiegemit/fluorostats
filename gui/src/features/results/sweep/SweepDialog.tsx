import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import type { Analysis, DataAnswer, Param } from "@/api/types";
import { Button, Dialog, Field, Notice, Select, Switch, TextInput } from "@/components";
import { useDataAsk } from "@/features/commands/useDataAsk";
import { FolderPicker } from "@/features/library/FolderPicker";
import { basename, dirname } from "@/lib/format";
import { groupedSettings } from "@/lib/settingGroups";
import { lastSeen, readsFrom } from "@/lib/missing";
import { MOVED_INPUT } from "@/lib/copy";
import { choiceName, exampleValues, optionLabel, FOLDER_PARAM, listNames, MAX_VALUES, notSweptText, parseValues, settingValue, sweepable, valueText } from "./sweepModel";
import s from "./Sweep.module.css";
import { naturalCompare } from "@/lib/names";

export const SWEEP_TITLE = "Repeat at other values…";

interface Props {
  analysis: Analysis | undefined;
  /** The run's settings (`runSettings`), for each setting's present value. */
  resolved: unknown;
  /** "this run" or "the experiment": what the present value is of. */
  of: string;
  /** The run's name, said in the title: the run repeated is the one on screen. */
  runName: string;
  /** The folder a folder run read: it can be repeated on the folders beside it. Null for a run on chosen stacks. */
  folder: string | null;
  /** Why a folder run cannot be repeated on other folders (its experiment chose its stacks), said under the setting. */
  folderWhy?: string | null;
  /** Why the run cannot be repeated at all (an input it read is gone), said instead of the form; null when it can. */
  refused?: string | null;
  /** The folder the run read, when it is gone (moved), or the last folder chosen for it that did not hold it: the dialog
      offers to choose where it is now (`onRelocate`), its picker opening beside this folder. */
  missing?: string | null;
  onRelocate?: (folder: string) => void;
  /** Where the moved stacks were chosen to be read from now (`onRelocate`), and how many: said once chosen. */
  relocated?: { folder: string; stacks: number | null } | null;
  /** The ground truth the run was last scored against (its repeats can be scored the same way); null when it was not scored. */
  truth: string | null;
  onClose: () => void;
  /** Start the runs (numbers, choices or folders), each scored as the run was with `score`; a refusal comes back as an Error and is shown. */
  /** `answer`: to the question before the repeats write among the data, once asked. */
  onStart: (setting: string, values: (number | string)[], score: boolean, answer?: DataAnswer) => Promise<void>;
  /** Why the server would refuse these values (`POST /api/sweep/check`), or null; absent: Start alone says. */
  check?: (setting: string, values: readonly number[]) => Promise<string | null>;
}

const runs = (n: number) => `${n} linked run${n === 1 ? "" : "s"}`;

/** The line under the values: the present value and what Start will run, or why the values cannot be run. */
function noteText(error: string | null, of: string, current: string | null, fresh: string[], unit: string): string {
  if (error) return error;
  const starts = fresh.length ? `this starts ${runs(fresh.length)}, at ${listNames(fresh)}${unit}.` : "";
  if (current === null) return starts ? `${starts[0]!.toUpperCase()}${starts.slice(1)}` : "";
  return `${of[0]!.toUpperCase()}${of.slice(1)} uses ${current}${unit}${starts ? `; ${starts}` : "."}`;
}

/** The folders beside `folder` (its siblings, in natural order), the run's own left out. */
function useSiblings(folder: string | null, on: boolean) {
  const listing = useQuery({ queryKey: ["files", dirname(folder ?? "")], queryFn: () => api.files(dirname(folder!)), enabled: on && !!folder });
  const names = (listing.data?.entries ?? []).filter((e) => e.kind === "folder" && e.path !== folder).sort((a, b) => naturalCompare(a.name, b.name));
  return { folders: names.map((e) => e.path), loading: listing.isPending && on, error: listing.error };
}

/** The setting the dialog opens on: the first everyday number setting, else the first everyday choice, else the first. */
const defaultSetting = (params: readonly Param[]) =>
  (params.find((p) => !p.advanced && (p.kind === "number" || p.kind === "integer")) ?? params.find((p) => !p.advanced) ?? params[0])?.name ?? "";

/** Start the runs, then close; a refusal is kept to show (`said`), as is the question before writing among the data. */
function useStart(onStart: Props["onStart"], onClose: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { attempt, asking } = useDataAsk((e) => setError(e instanceof Error ? e.message : String(e)));
  const run = async (setting: string, values: (number | string)[], score: boolean) => {
    setBusy(true);
    setError(null);
    await attempt(async (answer) => {
      await onStart(setting, values, score, answer);
      onClose();
    });
    setBusy(false);
  };
  const said =
    asking ??
    (error && (
      <p className={s.error} role="alert">
        {error}
      </p>
    ));
  return { busy, said, setError, run };
}

/** Choose one setting (a number, a choice such as the threshold method, or a folder run's folder) and its values: one linked run per value, same everything else. */
/** The values typed, checked by the server as Start would check them (a bound, what the run's stacks hold): its refusal
    is said and Start waits, never offering "this starts 2 linked runs" for values Start refuses (r15 ood N11), and never
    a refusal left in the console (L26). */
function useValuesCheck(check: Props["check"], setting: string, values: readonly number[]) {
  const on = !!check && values.length > 0;
  const said = useQuery({ queryKey: ["sweep-check", setting, values], queryFn: () => check!(setting, values), enabled: on, staleTime: Infinity });
  const why = on ? (said.data ?? null) : null;
  return { refused: why && `${why[0]!.toUpperCase()}${why.slice(1)}.`, checking: on && said.isPending };
}

export function SweepDialog({ analysis, resolved, of, runName, folder, folderWhy = null, refused = null, missing = null, onRelocate, relocated = null, truth, onClose, onStart, check }: Props) {
  const params = [...sweepable(analysis, resolved), ...(folder ? [FOLDER_PARAM] : [])];
  const notSwept = notSweptText(analysis);
  const [setting, setSetting] = useState(defaultSetting(params));
  const [text, setText] = useState("");
  const [ticked, setTicked] = useState<string[]>([]);
  const [score, setScore] = useState(true);
  const { busy, said, setError, run } = useStart(onStart, onClose);
  const param = params.find((p) => p.name === setting);
  const kind = param?.kind === "choice" ? "choice" : param?.kind === "folder" ? "folder" : "number";
  const siblings = useSiblings(folder, kind === "folder");
  const current = param && kind !== "folder" ? settingValue(resolved, param) : null;
  const parsed = parseValues(text);
  const numbers = parsed.values.filter((v) => v !== current);
  const values: (number | string)[] = kind === "number" ? numbers : ticked;
  const typed = kind === "number" ? (text.trim() ? parsed.error : null) : ticked.length > MAX_VALUES ? `At most ${MAX_VALUES} at once.` : null;
  const asked = useValuesCheck(check, setting, kind === "number" && !typed ? numbers : []);
  const problem = typed ?? asked.refused;
  const named = (v: number | string) => (typeof v === "number" ? valueText(v) : kind === "folder" ? basename(v) : choiceName(param!, v));
  const currentName = kind === "folder" ? basename(folder ?? "") : current === null ? null : named(current);
  const choose = (name: string) => {
    setSetting(name);
    setTicked([]);
    setError(null);
  };
  const count = values.length;
  const footer = (
    <>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" loading={busy} disabled={!count || !!problem || asked.checking || !!refused} onClick={() => void run(setting, values, !!truth && score)}>
        {count ? `Start ${count} run${count === 1 ? "" : "s"}` : "Start"}
      </Button>
    </>
  );
  const unit = kind === "number" && param?.unit ? ` ${param.unit}` : "";
  // nothing to start yet: said beside the disabled Start, never left to guess
  const none = !count && !problem && kind !== "number" ? "Tick at least one value to start." : "";
  const note = [noteText(problem, of, currentName, values.map(named), unit), none].filter(Boolean).join(" ");
  return (
    <Dialog title={`Repeat “${runName}” at other values`} subtitle="Each value runs the same analysis again, changing only this setting, so you can see whether the result depends on it." onClose={onClose} footer={footer}>
      {refused || params.length === 0 ? (
        <NotRepeatable refused={refused} missing={missing} onRelocate={onRelocate} />
      ) : (
        <div className={s.form}>
          {relocated && <p className={s.note}>{readsFrom(relocated.folder, relocated.stacks)}</p>}
          <SettingField params={params} all={analysis?.params ?? []} setting={setting} onSetting={choose} />
          {folderWhy && <p className={s.note}>Other folders are not offered: {folderWhy}.</p>}
          {notSwept && <p className={s.note}>{notSwept}</p>}
          {kind === "number" && <NumberValues text={text} onText={setText} current={typeof current === "number" ? current : null} param={param} error={text.trim() !== "" ? problem : null} />}
          {kind === "choice" && param && <Picks legend="Choices" options={(param.choices ?? []).filter((c) => c !== current)} name={(c) => choiceName(param, c)} ticked={ticked} onTicked={setTicked} />}
          {kind === "folder" && <FolderValues siblings={siblings} ticked={ticked} onTicked={setTicked} />}
          <p className={s.note} aria-live="polite">
            {note}
          </p>
          {truth && <ScoreSwitch truth={truth} folder={kind === "folder"} on={score} onChange={setScore} />}
          {said}
        </div>
      )}
    </Dialog>
  );
}

/** Why the dialog offers nothing to start: the run cannot be repeated (`refused`), or has no setting to vary. When the
    folder it read is gone (`missing`), the way to say where it is now. */
function NotRepeatable({ refused, missing, onRelocate }: { refused: string | null; missing: string | null; onRelocate?: (folder: string) => void }) {
  const [picking, setPicking] = useState(false);
  // the moved folder by its name and the folders it was in, never its whole path (r13 walk-3 R13-12)
  const said = refused && missing ? refused.split(missing).join(`“${basename(missing)}” in ${lastSeen(missing)}`) : refused;
  const why = said && `${said[0]!.toUpperCase()}${said.slice(1)}.`;
  if (refused && missing && onRelocate)
    return (
      <>
        <Notice title={MOVED_INPUT}>
          {why}
          <span className={s.relocate}>
            <Button size="sm" onClick={() => setPicking(true)}>
              Choose the folder…
            </Button>
          </span>
        </Notice>
        {picking && (
          <FolderPicker
            title="Where the stacks are now"
            start={dirname(missing)}
            mode={{ kind: "folder", onPick: (path: string) => (setPicking(false), onRelocate(path)), summary: readsFrom }}
            onCancel={() => setPicking(false)}
          />
        )}
      </>
    );
  if (refused) return <Notice title="This run cannot be repeated">{why}</Notice>;
  return <Notice title="Nothing to vary">This analysis has no setting to repeat it at.</Notice>;
}

/** The label of the menu's first section: the settings a form shows before its groups. */
const MAIN_SETTINGS = "Main settings";

/** `all`: every setting of the analysis, for a size's name, which its other unit's setting (left out of `params`) gives. */
function SettingField({ params, all, setting, onSetting }: { params: Param[]; all: readonly Param[]; setting: string; onSetting: (name: string) => void }) {
  const id = useId();
  const option = (p: Param) => (
    <option key={p.name} value={p.name}>
      {p.kind === "folder" ? "Folder (the same analysis on other folders)" : optionLabel(p, all)}
    </option>
  );
  // the settings form's own sections: the settings it shows first, then its labelled groups of the rest
  const sections = [{ id: "main", label: MAIN_SETTINGS, params: params.filter((p) => !p.advanced) }, ...groupedSettings(params.filter((p) => p.advanced))].filter((sec) => sec.params.length > 0);
  return (
    // under its label, as the values field is: both start at the dialog's one left edge
    <Field label="Setting" htmlFor={id} inline={false}>
      <Select id={id} value={setting} onChange={(e) => onSetting(e.target.value)}>
        {sections.length > 1
          ? sections.map((sec) => (
              <optgroup key={sec.id} label={sec.label}>
                {sec.params.map(option)}
              </optgroup>
            ))
          : params.map(option)}
      </Select>
    </Field>
  );
}

/** The values typed; while they cannot run, why is the field's description as well as its hint, so a screen reader ties it to the field. */
function NumberValues({ text, onText, current, param, error }: { text: string; onText: (t: string) => void; current: number | null; param?: Param; error: string | null }) {
  const id = useId();
  const example = `e.g. ${exampleValues(current, param).map(valueText).join(", ")}`;
  const hint = "Numbers separated by commas or spaces.";
  return (
    <Field label="Values" htmlFor={id} help={error ? `${error} ${hint}` : hint} inline={false}>
      <TextInput id={id} value={text} onChange={onText} placeholder={example} aria-invalid={!!error} />
    </Field>
  );
}

/** A list of values to tick, each one run. */
function Picks({ legend, options, name, ticked, onTicked }: { legend: string; options: string[]; name: (v: string) => string; ticked: string[]; onTicked: (v: string[]) => void }) {
  const toggle = (v: string, on: boolean) => onTicked(options.filter((o) => (o === v ? on : ticked.includes(o))));
  return (
    <fieldset className={s.picks}>
      <legend className={s.legend}>{legend}</legend>
      {options.map((o) => (
        // a checkbox each: the hint says "tick", and a value to run is ticked, never switched on (a switch is for a setting)
        <label key={o} className={s.pick} title={o}>
          <input type="checkbox" checked={ticked.includes(o)} onChange={(e) => toggle(o, e.target.checked)} />
          <span>{name(o)}</span>
        </label>
      ))}
    </fieldset>
  );
}

function FolderValues({ siblings, ticked, onTicked }: { siblings: ReturnType<typeof useSiblings>; ticked: string[]; onTicked: (v: string[]) => void }) {
  if (siblings.error) return <p className={s.error}>The folders beside this run's folder could not be listed: {siblings.error.message}</p>;
  if (siblings.loading) return <p className={s.note}>Listing the folders beside this run's folder…</p>;
  if (!siblings.folders.length) return <p className={s.note}>There is no other folder beside the one this run read.</p>;
  return <Picks legend="Folders beside the one this run read" options={siblings.folders} name={basename} ticked={ticked} onTicked={onTicked} />;
}

/** Score each repeat as the run was: against the same ground truth, or on another folder, against that folder's own. */
function ScoreSwitch({ truth, folder, on, onChange }: { truth: string; folder: boolean; on: boolean; onChange: (on: boolean) => void }) {
  const help = folder ? `This run was scored against ${basename(truth)}; each folder is scored against its own ground truth, found the same way.` : `This run was scored against ${basename(truth)}; each repeat is scored against it too, once it has finished.`;
  return (
    <Field label="Scores" help={help}>
      <Switch checked={on} onChange={onChange} label="Score each repeat against the ground truth" showLabel />
    </Field>
  );
}
