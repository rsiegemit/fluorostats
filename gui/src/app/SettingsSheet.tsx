import { useCallback, useState, type ReactNode } from "react";
import { create } from "zustand";
import { useRoots } from "@/api/hooks";
import { Button, Dialog, Switch, useOneSheet } from "@/components";
import { host } from "@/lib/host";
import { setSingleKeys, singleKeysOn } from "@/lib/shortcuts";
import { useModKey } from "@/lib/useModKey";
import s from "./SettingsSheet.module.css";
import { SINGLE_KEYS } from "@/lib/copy";
import { APP_NAME } from "@/lib/appName";

/** Whether the settings sheet is open (FluoroStats › Settings…, ⌘,). */
export const useSettingsSheet = create<{ open: boolean }>(() => ({ open: false }));
export const openSettings = () => useSettingsSheet.setState({ open: true });

/** The most characters a folder's path shows before its middle gives way to "…". */
const PATH_CHARS = 44;

/** A long path cut in its middle, never inside its last folder's name: "/Users/me/…/fluorostats/gui". */
export function middlePath(path: string, max = PATH_CHARS): string {
  if (path.length <= max) return path;
  const parts = path.split(/(?<=[\\/])/);
  const last = parts.pop() ?? path;
  let head = "";
  for (const part of parts) {
    if (head.length + part.length + last.length + 1 > max) break;
    head += part;
  }
  const sep = path.includes("/") ? "/" : "\\";
  return `${head}…${sep}${last}`;
}

/** One setting on a grouped list, as macOS Settings lays it out: its name at the left, its control at the right, a line of help under both. */
function Row({ label, control, hint, id }: { label: ReactNode; control: ReactNode; hint?: ReactNode; id?: string }) {
  return (
    <div className={s.row}>
      <span className={s.label} id={id}>
        {label}
      </span>
      <span className={s.control}>{control}</span>
      {hint && <p className={s.hint}>{hint}</p>}
    </div>
  );
}

/** A titled group of rows on one inset surface. */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={s.group} aria-label={title}>
      <h3 className={s.groupTitle}>{title}</h3>
      <div className={s.rows}>{children}</div>
    </section>
  );
}

/** A folder as a row's value: its path cut in the middle, whole in its tooltip, and the host's way to reveal it. */
function FolderValue({ path }: { path: string }) {
  return (
    <>
      <span className={s.path} title={path} data-selectable="">
        {middlePath(path)}
      </span>
      {host.revealLabel && (
        <Button size="sm" onClick={() => void host.reveal(path)}>
          {host.revealLabel}
        </Button>
      )}
    </>
  );
}

/** The settings FluoroStats has: whether single keys act, where it keeps its own runs, and the folders it may read. */
export function SettingsSheet({ onClose }: { onClose: () => void }) {
  const [single, setSingle] = useState(singleKeysOn);
  const roots = useRoots().data;
  const workdir = roots?.workdir ?? null;
  return (
    <Dialog title="Settings" onClose={onClose}>
      <div className={s.groups}>
        <Group title="Keyboard">
          <Row
            label={SINGLE_KEYS}
            control={
              <Switch
                checked={single}
                label={SINGLE_KEYS}
                onChange={(on) => {
                  setSingleKeys(on);
                  setSingle(on);
                }}
              />
            }
            hint="Letters and digits act only in the viewer and the stack rail; ? shows the shortcuts."
          />
        </Group>
        {workdir && (
          <Group title="Folders">
            <Row
              label="Results folder"
              control={<FolderValue path={workdir} />}
              hint={`Runs saved in “${APP_NAME}” go here. A run can be saved in any folder instead, from Experiment’s “Save in”.`}
            />
            {(roots?.roots ?? []).map((root, i) => (
              <Row key={root} label={i === 0 ? "Reads from" : ""} control={<FolderValue path={root} />} />
            ))}
          </Group>
        )}
      </div>
    </Dialog>
  );
}

/** The sheet wherever the app is, opened from the menu or with ⌘, (Ctrl+, elsewhere). */
export function SettingsHost() {
  const open = useSettingsSheet((st) => st.open);
  const close = useCallback(() => useSettingsSheet.setState({ open: false }), []);
  useModKey(",", openSettings);
  useOneSheet(open, close);
  return open ? <SettingsSheet onClose={close} /> : null;
}
