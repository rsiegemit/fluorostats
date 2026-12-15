// The app's own updates (desktop only; a browser tab has none): checked when it opens and
// once a day while it runs, said only when a newer version is out, and installed only on
// a click. Help › Check for Updates… (the app menu's on a Mac) and Settings ask at once and
// say every answer: up to date, offline, an error.

import { useCallback, useEffect } from "react";
import { create } from "zustand";
import { Button, Dialog, ProgressLine, useOneSheet } from "@/components";
import { APP_NAME } from "@/lib/appName";
import { fmtBytes } from "@/lib/format";
import { host } from "@/lib/host";
import type { AvailableUpdate, Updates } from "@/lib/host/types";
import s from "./UpdateSheet.module.css";

/** How often a running app checks again. */
export const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

/** What the update sheet shows; null when it is closed. */
export type UpdateStep =
  | { step: "checking" }
  | { step: "available"; update: AvailableUpdate }
  | { step: "current"; version: string }
  | { step: "failed"; title: string; message: string }
  | { step: "downloading"; version: string; done: number; total: number | null }
  | { step: "ready"; version: string };

export const useUpdateSheet = create<{ shown: UpdateStep | null }>(() => ({ shown: null }));
const show = (shown: UpdateStep | null) => useUpdateSheet.setState({ shown });

/** Why a step failed, in words: offline said as such, else the updater's own message. */
function failure(title: string, e: unknown): UpdateStep {
  const offline = typeof navigator !== "undefined" && !navigator.onLine;
  const message = offline ? "You seem to be offline. Connect to the internet and try again." : `${e instanceof Error ? e.message : String(e)}. Try again later.`;
  return { step: "failed", title, message };
}

/** Ask whether a newer version is out. `asked`: the person asked (the menu, Settings), so every answer is said;
    otherwise (at launch, daily) only a newer version is, and nothing interrupts a sheet already showing. */
export async function checkForUpdates(asked: boolean, updates: Updates | null = host.updates): Promise<void> {
  if (!updates) return;
  if (asked) show({ step: "checking" });
  try {
    const update = await updates.check();
    if (update && (asked || !useUpdateSheet.getState().shown)) show({ step: "available", update });
    else if (!update && asked) show({ step: "current", version: await host.version() });
  } catch (e) {
    if (asked) show(failure("Could not check for updates", e));
  }
}

/** Download, verify and install `update`, saying how far it got. */
export async function installUpdate(update: AvailableUpdate): Promise<void> {
  const { version } = update;
  show({ step: "downloading", version, done: 0, total: null });
  try {
    // a sheet closed during the download stays closed until the install is done
    await update.install((done, total) => useUpdateSheet.getState().shown?.step === "downloading" && show({ step: "downloading", version, done, total }));
    show({ step: "ready", version });
  } catch (e) {
    show(failure(`${APP_NAME} ${version} could not be installed`, e));
  }
}

/** A newer version: its notes, and Later or Update now. */
function AvailableSheet({ update, onClose }: { update: AvailableUpdate; onClose: () => void }) {
  return (
    <Dialog
      title={`${APP_NAME} ${update.version} is available`}
      onClose={onClose}
      scrollLabel="Release notes"
      footer={
        <>
          <Button onClick={onClose}>Later</Button>
          <Button variant="primary" onClick={() => void installUpdate(update)}>
            Update now
          </Button>
        </>
      }
    >
      <p className={s.notes}>{update.notes.trim() || "This version has no release notes."}</p>
    </Dialog>
  );
}

/** Installed: relaunch now, or keep working in this version. */
function ReadySheet({ version, onClose, updates }: { version: string; onClose: () => void; updates: Updates }) {
  return (
    <Dialog
      title={`${APP_NAME} ${version} is installed`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Later</Button>
          <Button variant="primary" onClick={() => void updates.relaunch()}>
            Relaunch now
          </Button>
        </>
      }
    >
      <p className={s.text}>Relaunch {APP_NAME} to start using it. Until then this version keeps running.</p>
    </Dialog>
  );
}

function UpdateSheet({ shown, onClose, updates }: { shown: UpdateStep; onClose: () => void; updates: Updates }) {
  const ok = (
    <Button variant="primary" onClick={onClose}>
      OK
    </Button>
  );
  switch (shown.step) {
    case "checking":
      return (
        <Dialog title="Checking for updates…" onClose={onClose}>
          <ProgressLine fraction={null} label="Checking for updates" />
        </Dialog>
      );
    case "available":
      return <AvailableSheet update={shown.update} onClose={onClose} />;
    case "current":
      return (
        <Dialog title={`You’re up to date (version ${shown.version})`} onClose={onClose} footer={ok}>
          <p className={s.text}>This is the newest version of {APP_NAME}.</p>
        </Dialog>
      );
    case "failed":
      return (
        <Dialog title={shown.title} onClose={onClose} footer={ok}>
          <p className={s.text}>{shown.message}</p>
        </Dialog>
      );
    case "downloading": {
      const { done, total } = shown;
      return (
        <Dialog title={`Downloading ${APP_NAME} ${shown.version}…`} onClose={onClose}>
          <div className={s.progress}>
            <ProgressLine fraction={total ? done / total : null} label={`Downloading ${APP_NAME} ${shown.version}`} />
            <p className={s.text}>{total ? `${fmtBytes(done)} of ${fmtBytes(total)}` : fmtBytes(done)}</p>
          </div>
        </Dialog>
      );
    }
    case "ready":
      return <ReadySheet version={shown.version} onClose={onClose} updates={updates} />;
  }
}

/** Checks at launch and once a day, and shows the sheet wherever the app is; nothing where the app cannot update itself. */
export function UpdateHost({ updates = host.updates }: { updates?: Updates | null }) {
  const shown = useUpdateSheet((st) => st.shown);
  // closing a download in progress only hides it: the install goes on and says when it is ready
  const close = useCallback(() => show(null), []);
  useOneSheet(shown !== null, close);
  useEffect(() => {
    if (!updates) return;
    void checkForUpdates(false, updates);
    const daily = window.setInterval(() => void checkForUpdates(false, updates), CHECK_EVERY_MS);
    return () => window.clearInterval(daily);
  }, [updates]);
  return updates && shown ? <UpdateSheet shown={shown} onClose={close} updates={updates} /> : null;
}
