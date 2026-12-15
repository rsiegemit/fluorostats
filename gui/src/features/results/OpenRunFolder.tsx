import { useState, type FormEvent } from "react";
import clsx from "clsx";
import { api, ApiError } from "@/api/client";
import type { Run } from "@/api/types";
import { Button, Dialog } from "@/components";
import { FolderPicker } from "@/features/library/FolderPicker";
import { isTableName } from "@/features/library/libraryModel";
import s from "./OpenRunFolder.module.css";
import { OPEN_RESULTS_FOLDER } from "@/lib/copy";
import { APP_NAME } from "@/lib/appName";
import { RUN_RECORD } from "@/lib/analyses";

const NOT_A_RUN =
  `That folder has no ${RUN_RECORD}, so it is not a ${APP_NAME} results folder. Choose the folder a run wrote its tables into.`;

/** Open a results folder: paste its path, or browse to a folder holding the run record. A dialog of its own,
    as "Open a table" is: in the runs index it was cut to the index's width, its path field too narrow to use. */
export function OpenRunFolder({ onOpen, onClose }: { onOpen: (path: string) => void; onClose: () => void }) {
  return (
    <Dialog wide title={OPEN_RESULTS_FOLDER} subtitle={`A folder a ${APP_NAME} run wrote its tables into, holding its ${RUN_RECORD}.`} onClose={onClose}>
      <FolderPicker title="Results folder" tall mode={{ kind: "run", onPick: onOpen }} onCancel={onClose}>
        <PathForm onOpen={onOpen} />
      </FolderPicker>
    </Dialog>
  );
}

/** Whether a folder with no run record holds tables: a script wrote them, and they open as tables, as choosing the folder in the list does (r29 real-data). */
const holdsScriptTables = (path: string) =>
  api.files(path).then(
    (listing) => !listing.in_run && listing.entries.some((e) => isTableName(e.name)),
    () => false,
  );

/** A typed path, checked against the server before it opens. */
function useOpenTypedPath(onOpen: (path: string) => void) {
  const [typed, setTyped] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const edit = (value: string) => {
    setTyped(value);
    setError(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const path = typed.trim();
    if (!path) return;
    setChecking(true);
    setError(null);
    try {
      const run = (await api.run(path)) as Run & { warning?: unknown };
      // A record that exists but cannot be read comes back as config: null with a
      // warning; the folder still opens and says so. No record at all is not a run.
      if (!run.config && !(typeof run.warning === "string" && run.warning)) {
        setError(NOT_A_RUN);
        return;
      }
      onOpen(run.path);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        if (await holdsScriptTables(path)) onOpen(path);
        else setError(NOT_A_RUN);
      } else setError(`${err instanceof Error ? err.message : String(err)}. Check the path, and that it is inside a folder ${APP_NAME} may read.`);
    } finally {
      setChecking(false);
    }
  };

  return { typed, edit, checking, error, submit };
}

function PathForm({ onOpen }: { onOpen: (path: string) => void }) {
  const { typed, edit, checking, error, submit } = useOpenTypedPath(onOpen);
  return (
    <div className={s.pathForm}>
      <form className={s.form} onSubmit={(e) => void submit(e)}>
        <input
          className={clsx(s.input, error && s.invalid)}
          value={typed}
          onChange={(e) => edit(e.target.value)}
          placeholder="Paste a folder path"
          aria-label="Results folder path"
          aria-invalid={!!error}
          aria-describedby={error ? "folder-picker-error" : undefined}
          spellCheck={false}
        />
        <Button type="submit" size="sm" variant="secondary" loading={checking} disabled={!typed.trim()}>
          Open
        </Button>
      </form>
      {error && (
        <p className={s.error} id="folder-picker-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
