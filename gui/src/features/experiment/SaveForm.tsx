import { Button } from "@/components";
import { basename, dirname } from "@/lib/format";
import type { SaveState } from "./useSaveExperiment";
import s from "./ExperimentWorkspace.module.css";

interface SaveFormProps {
  save: Extract<SaveState, { open: true }>;
  onChange: (next: SaveState) => void;
  /** `agreed`: the user said yes to saving inside the folders the stacks are read from. */
  onSave: (agreed?: boolean) => void;
}

/** Where to save the experiment, with what the last attempt did. */
export function SaveForm({ save, onChange, onSave }: SaveFormProps) {
  return (
    <form
      className={s.saveRow}
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      <label htmlFor="save-path" className={s.saveLabel}>
        Save as
      </label>
      <input id="save-path" className={s.savePath} value={save.path} onChange={(e) => onChange({ ...save, path: e.target.value, done: null, error: null, ask: null })} spellCheck={false} />
      <Button type="submit" size="sm" variant="primary" loading={save.busy} disabled={!save.path.trim().toLowerCase().endsWith(".json")}>
        Save
      </Button>
      <Button size="sm" variant="quiet" onClick={() => onChange({ open: false })}>
        Cancel
      </Button>
      <p className={s.saveMsg} role="status">
        {save.ask ? (
          <>
            {save.ask}{" "}
            <Button size="sm" onClick={() => onSave(true)}>
              Save in “{basename(dirname(save.path.trim()))}”
            </Button>
          </>
        ) : save.error ? (
          <span className={s.saveErr}>Not saved: {save.error}. Choose a .json path inside an allowed folder.</span>
        ) : save.done ? (
          `Saved. Reopen it from the library, or share the file with the stacks.`
        ) : !save.path.trim().toLowerCase().endsWith(".json") ? (
          "The file name must end in .json."
        ) : (
          "The stacks stay where they are; the file records which stacks, blanks and settings to use."
        )}
      </p>
    </form>
  );
}
