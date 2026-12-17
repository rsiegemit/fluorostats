import { useCallback, useEffect, useState, type ReactNode } from "react";
import clsx from "clsx";
import { create } from "zustand";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { useRoots } from "@/api/hooks";
import type { DeviceChoice } from "@/api/client";
import { host } from "@/lib/host";
import { Button, Dialog, PathValue, Select, Switch, useOneSheet } from "@/components";
import { checkForUpdates } from "./UpdateSheet";
import { setSingleKeys, singleKeysOn } from "@/lib/shortcuts";
import { useModKey } from "@/lib/useModKey";
import s from "./SettingsSheet.module.css";
import { RUNS_FOLDER, SINGLE_KEYS } from "@/lib/copy";

/** Whether the settings sheet is open (FluoroStats › Settings…, ⌘,). */
export const useSettingsSheet = create<{ open: boolean }>(() => ({ open: false }));
export const openSettings = () => useSettingsSheet.setState({ open: true });

/** One setting on a grouped list, as macOS Settings lays it out: its name at the left, its control at the right, a line of help under both. */
/** `top`: its label on its first line, beside a control of several lines (a list of folders: r13 aes X17). */
function Row({ label, control, hint, id, top = false }: { label: ReactNode; control: ReactNode; hint?: ReactNode; id?: string; top?: boolean }) {
  return (
    <div className={clsx(s.row, top && s.top)}>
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

/** The settings FluoroStats has: whether single keys act, where it keeps its own runs, and the folders it may read. */
/** A folder the file browser hides (a name in its path starts with a dot, as the runs folder's default does): said, with
    the host's way to it, so a folder the screens call by name is found on disk; nothing for a folder in plain sight. */
const hiddenWords = (path: string) =>
  path.split(/[\\/]/).some((part) => part.length > 1 && part.startsWith(".")) ? `, a hidden folder${host.revealLabel ? ` (${host.revealLabel} opens it)` : ""}` : "";

/** The version running and Check for Updates…, where the app can update itself (the desktop app). */
function UpdatesGroup() {
  const [version, setVersion] = useState("");
  useEffect(() => {
    host.version().then(setVersion, () => undefined);
  }, []);
  return (
    <Group title="Updates">
      <Row
        label={version ? `Version ${version}` : "Version"}
        control={<Button onClick={() => void checkForUpdates(true)}>Check for Updates…</Button>}
        hint="Checked when the app opens and once a day. A newer version is installed only when you choose Update now."
      />
    </Group>
  );
}

const DEVICES: { value: DeviceChoice; label: string }[] = [
  { value: "auto", label: "Automatic" },
  { value: "cpu", label: "CPU" },
  { value: "gpu", label: "GPU" },
];

/** Where analyses compute: Automatic (the GPU when there is one), the CPU, or the GPU; and the GPU this computer has. */
function ComputeGroup() {
  const queries = useQueryClient();
  const device = useQuery({ queryKey: ["device"], queryFn: api.device }).data;
  if (!device) return null;
  // a refused choice (the GPU gone since) shows the engine's choice again
  const choose = (choice: DeviceChoice) =>
    void api.setDevice(choice).then(
      (d) => queries.setQueryData(["device"], d),
      () => queries.invalidateQueries({ queryKey: ["device"] }),
    );
  return (
    <Group title="Computing">
      <Row
        label="Run analyses on"
        control={
          <Select quiet aria-label="Run analyses on" value={device.choice} onChange={(e) => choose(e.target.value as DeviceChoice)}>
            {DEVICES.map((d) => (
              <option key={d.value} value={d.value} disabled={d.value === "gpu" && !device.gpu}>
                {d.label}
              </option>
            ))}
          </Select>
        }
        hint={
          device.gpu
            ? `GPU: ${device.gpu}. Automatic uses it; counts and masks are the same on either, measurements agree to rounding.`
            : "No supported GPU found: analyses run on the CPU. A GPU needs an NVIDIA card and the Python package with its gpu extra; the desktop app always computes on the CPU."
        }
      />
    </Group>
  );
}

function SettingsSheet({ onClose }: { onClose: () => void }) {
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
              label={RUNS_FOLDER}
              control={<PathValue className={s.path} path={workdir} show="path" />}
              hint={`Runs saved in “${RUNS_FOLDER}” go here${hiddenWords(workdir)}. A run can be saved in any folder instead, from Experiment’s “Save in”.`}
            />
            {/* every folder it reads under the one label, never a row with an empty name */}
            {(roots?.roots ?? []).length > 0 && (
              <Row
                top
                label="Reads from"
                control={
                  <span className={s.paths}>
                    {(roots?.roots ?? []).map((root) => (
                      <PathValue key={root} className={s.path} path={root} show="path" elide />
                    ))}
                  </span>
                }
              />
            )}
          </Group>
        )}
        <ComputeGroup />
        {host.updates && <UpdatesGroup />}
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
