import { useCallback, useEffect, type ReactNode } from "react";
import { create } from "zustand";
import { useHealth } from "@/api/hooks";
import { Button, Dialog, useOneSheet } from "@/components";
import { APP_NAME } from "@/lib/appName";
import { host } from "@/lib/host";
import { pressShortcut } from "@/lib/host/appMenu";
import { FILES_AND_FOLDERS } from "@/lib/host/openPaths";
import { isMac, typingIn } from "@/lib/shortcuts";
import { modKey } from "@/lib/useModKey";
import s from "./HelpSheet.module.css";

/** Whether the help sheet is open (Help › FluoroStats Help). */
export const useHelpSheet = create<{ open: boolean }>(() => ({ open: false }));
export const openHelp = () => useHelpSheet.setState({ open: true });

/** One part of the help: a heading and what it says. */
function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={s.part} aria-label={title}>
      <h3 className={s.title}>{title}</h3>
      {children}
    </section>
  );
}

/** What the desktop app and a Mac add: a run kept going in the background, and folders macOS guards. */
function DesktopParts({ mac }: { mac: boolean }) {
  return (
    <>
      {host.desktop && (
        <Part title="While a run goes on">
          <p>
            {mac
              ? `Closing the window or quitting during a run asks whether to keep it running. Kept running, ${APP_NAME} steps into the background; when the run ends, its Dock icon shows a badge and bounces once, and macOS shows a notification if ${APP_NAME} may send them. Click the icon or the notification to see the results.`
              : "Closing the window or quitting during a run asks whether to keep it running. Kept running, the window is minimised; its taskbar button flashes when the run ends."}
          </p>
        </Part>
      )}
      {mac && (
        <Part title={`If ${APP_NAME} can’t read a folder`}>
          <p>
            macOS asks before an app reads your Downloads, Documents or Desktop folder, or an external or network drive. If {APP_NAME} was not allowed, turn it on in System Settings › Privacy & Security › Files and Folders (for any other folder, under Full Disk Access), then open the folder again.
          </p>
          {/* the Mac app can open the pane where it is allowed */}
          {host.desktop && (
            <Button size="sm" onClick={() => void host.openExternal(FILES_AND_FOLDERS)}>
              Open System Settings
            </Button>
          )}
        </Part>
      )}
    </>
  );
}

/** FluoroStats' own help, in the app: how the work goes from a folder of stacks to a figure. It needs no
    network, so it is there offline and on a machine that has never seen the project's page. */
export function HelpSheet({ onClose }: { onClose: () => void }) {
  const version = useHealth().data?.version;
  // keys as a menu writes them: ⌘O on a Mac, Ctrl+O elsewhere
  const mod = (key: string) => (isMac() ? `⌘${key}` : `Ctrl+${key}`);
  const mac = host.platform === "mac";
  const showKeys = () => {
    onClose();
    pressShortcut("shortcuts");
  };
  return (
    <Dialog title={`${APP_NAME} Help`} subtitle={version ? `Version ${version}` : undefined} onClose={onClose} wide scrollLabel="Help">
      <div className={s.parts}>
        <Part title="Open your data">
          <p>
            {host.desktop
              ? `File › Open Folder… (${mod("O")}) opens a dataset: a folder holding one sub-folder per condition, each with its stacks, or one folder of stacks named by condition (A_1, A_2, B_1). File › Open Stack… opens one stack. A folder or a stack dropped on the window or on the Dock icon opens too.`
              : `The library on the left lists the folders ${APP_NAME} may read: choose a dataset folder, with one sub-folder per condition or its stacks named by condition (A_1, A_2, B_1), then a stack in it.`}
          </p>
        </Part>
        <Part title="Explore a stack">
          <p>Look through the open stack slice by slice, from the side or in 3D, one channel at a time or together. Choose an analysis and change its settings: the preview on the stack follows each change.</p>
        </Part>
        <Part title="Set up and run an experiment">
          <p>
            In Experiment, “Fill from a folder” makes one condition per sub-folder of the dataset, or one per name for stacks named by condition. Give each condition its blank if it has one, check the settings (those tuned in Explore carry over), then Run the experiment ({mod("R")}). {APP_NAME} asks first about anything that would change what is counted.
          </p>
        </Part>
        <Part title="Read the results">
          <p>Each run’s tables, statistics and charts, with the record of its settings and version for a methods section. From its tables, compare groups, plan a sample size or make a figure. Export ({mod("E")}) saves the tables; every chart saves as SVG or PNG.</p>
        </Part>
        <DesktopParts mac={mac} />
        <Part title="Keys">
          <p>The keyboard sheet (the ? at the right of the top bar) lists every shortcut{host.desktop ? ", and the keys of the menu bar’s commands" : ""}.</p>
          <Button size="sm" onClick={showKeys}>
            Show the keyboard shortcuts
          </Button>
        </Part>
      </div>
    </Dialog>
  );
}

/** The sheet wherever the app is, opened from Help › FluoroStats Help. */
export function HelpHost() {
  const open = useHelpSheet((st) => st.open);
  const close = useCallback(() => useHelpSheet.setState({ open: false }), []);
  useOneSheet(open, close);
  // ⌘? (Ctrl+? elsewhere), as the Help menu says, in the browser too; "?" alone shows the shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!modKey(e) || e.altKey || e.key !== "?" || typingIn(e.target)) return;
      e.preventDefault();
      openHelp();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return open ? <HelpSheet onClose={close} /> : null;
}
