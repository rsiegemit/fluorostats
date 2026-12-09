import { useCallback, useState } from "react";
import { create } from "zustand";
import { useRoots } from "@/api/hooks";
import { Button, Dialog, Switch } from "@/components";
import { host } from "@/lib/host";
import { setSingleKeys, singleKeysOn } from "@/lib/shortcuts";
import { useModKey } from "@/lib/useModKey";
import s from "./SettingsSheet.module.css";

/** Whether the settings sheet is open (FluoroStats › Settings…, ⌘,). */
export const useSettingsSheet = create<{ open: boolean }>(() => ({ open: false }));
export const openSettings = () => useSettingsSheet.setState({ open: true });

/** The settings FluoroStats has: whether single keys act, and where it keeps its own runs. */
export function SettingsSheet({ onClose }: { onClose: () => void }) {
  const [single, setSingle] = useState(singleKeysOn);
  const workdir = useRoots().data?.workdir ?? null;
  return (
    <Dialog title="Settings" onClose={onClose}>
      <div className={s.rows}>
        <div className={s.row}>
          <Switch
            checked={single}
            showLabel
            label="Single-key shortcuts"
            onChange={(on) => {
              setSingleKeys(on);
              setSingle(on);
            }}
          />
          <p className={s.hint}>Letters and digits act only in the viewer and the stack rail; ? shows the shortcuts.</p>
        </div>
        {workdir && (
          <div className={s.row}>
            <span className={s.label}>FluoroStats’ own results folder</span>
            <span className={s.path} title={workdir}>
              {workdir}
            </span>
            <p className={s.hint}>Runs saved in “FluoroStats” go here. A run can be saved in any folder instead, from Experiment’s “Save in”.</p>
            {host.revealLabel && (
              <Button size="sm" variant="quiet" className={s.reveal} onClick={() => void host.reveal(workdir)}>
                {host.revealLabel}
              </Button>
            )}
          </div>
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
  return open ? <SettingsSheet onClose={close} /> : null;
}
