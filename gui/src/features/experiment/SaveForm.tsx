import { Button } from "@/components";
import type { SaveState } from "./useSaveExperiment";
import s from "./ExperimentWorkspace.module.css";

interface SaveFormProps {
  save: Extract<SaveState, { open: true }>;
  onChange: (next: SaveState) => void;
  onSave: () => void;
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
      <input id="save-path" className={s.savePath} value={save.path} onChange={(e) => onChange({ ...save, path: e.target.value, done: null, error: null })} spellCheck={false} />
      <Button type="submit" size="sm" variant="primary" loading={save.busy} disabled={!save.path.trim().toLowerCase().endsWith(".json")}>
        Save
      </Button>
      <Button size="sm" variant="ghost" onClick={() => onChange({ open: false })}>
        Cancel
      </Button>
      <p className={s.saveMsg} role="status">
        {save.error ? (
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
