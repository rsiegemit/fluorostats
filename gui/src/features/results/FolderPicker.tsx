import { useState, type FormEvent } from "react";
import clsx from "clsx";
import { ChevronLeft, Folder, FolderCheck, HardDrive, X } from "lucide-react";
import { api, ApiError } from "@/api/client";
import { useFiles, useRoots } from "@/api/hooks";
import type { Run } from "@/api/types";
import { Button, IconButton, Skeleton } from "@/components";
import { basename } from "@/lib/format";
import s from "./FolderPicker.module.css";

const NOT_A_RUN =
  "That folder has no run_config.json, so it is not a FluoroStats results folder. Choose the folder a run wrote its tables into.";

/** Open a results folder: paste its path, or browse to a folder holding run_config.json. */
export function FolderPicker({ onOpen, onClose }: { onOpen: (path: string) => void; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dir, setDir] = useState<string | null>(null);
  const roots = useRoots();
  const listing = useFiles(dir);
  const rootList = roots.data ? [...new Set([...roots.data.roots, roots.data.workdir])] : [];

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
      if (err instanceof ApiError && err.status === 404) setError(NOT_A_RUN);
      else setError(`${err instanceof Error ? err.message : String(err)}. Check the path, and that it is inside a folder FluoroStats may read.`);
    } finally {
      setChecking(false);
    }
  };

  const entries = (listing.data?.entries ?? []).filter((e) => e.kind === "folder" || e.kind === "run");

  return (
    <div className={s.picker}>
      <div className={s.head}>
        <span className={s.title}>Open a results folder</span>
        <IconButton size="sm" label="Close" icon={<X size={14} strokeWidth={1.75} />} onClick={onClose} />
      </div>
      <form className={s.form} onSubmit={(e) => void submit(e)}>
        <input
          className={clsx(s.input, error && s.invalid)}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            setError(null);
          }}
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
      <div className={s.browse}>
        <div className={s.where}>
          {dir ? (
            <button
              type="button"
              className={s.up}
              onClick={() => setDir(listing.data?.parent && isInsideRoot(listing.data.parent, rootList) ? listing.data.parent : null)}
            >
              <ChevronLeft size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>{basename(dir)}</span>
            </button>
          ) : (
            <span className={s.whereText}>Folders FluoroStats may read</span>
          )}
        </div>
        <ul className={s.entries}>
          {!dir &&
            rootList.map((r) => (
              <li key={r}>
                <button type="button" className={s.entry} onClick={() => setDir(r)} title={r}>
                  <HardDrive size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span className={s.entryName}>{basename(r)}</span>
                </button>
              </li>
            ))}
          {dir && listing.isPending && (
            <li className={s.loading}>
              <Skeleton height={22} />
              <Skeleton height={22} />
            </li>
          )}
          {dir && listing.isError && <li className={s.error}>This folder could not be listed: {listing.error.message}</li>}
          {dir && listing.data && entries.length === 0 && <li className={s.empty}>No folders here.</li>}
          {entries.map((e) => (
            <li key={e.path}>
              {e.kind === "run" ? (
                <button type="button" className={clsx(s.entry, s.runEntry)} onClick={() => onOpen(e.path)} title={e.path}>
                  <FolderCheck size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span className={s.entryName}>{e.name}</span>
                  <span className={s.tag}>Results</span>
                </button>
              ) : (
                <button type="button" className={s.entry} onClick={() => setDir(e.path)} title={e.path}>
                  <Folder size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span className={s.entryName}>{e.name}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

const isInsideRoot = (path: string, roots: string[]) =>
  roots.some((r) => path === r || path.startsWith(r.endsWith("/") ? r : `${r}/`));
