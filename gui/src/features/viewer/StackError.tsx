import { useNavigate } from "react-router-dom";
import { ApiError } from "@/api/client";
import { useApp } from "@/app/store";
import { Button, EmptyState } from "@/components";
import { basename, dirname } from "@/lib/format";
import { deniedHelp } from "@/lib/host/openPaths";
import { host } from "@/lib/host";
import { isMissing, lastSeen, shownName, withNames } from "@/lib/missing";
import s from "./Viewer.module.css";

/** Why a stack that exists could not be read, in words: what to allow when the system refused it
    (macOS privacy settings), the install's own fault when a part of it is missing (no file to blame),
    else the reader's reason with paths said by name. `settings`: the System Settings pane to open. */
export function stackFailure(path: string, error: Error): { title: string; message: string; settings: string | null } {
  const reason = error instanceof ApiError ? error.reason : null;
  if (reason === "permission") return deniedHelp(path, host.platform, host.desktop);
  const title = `${basename(path)} could not be read`;
  // the engine's words after "cannot read <name>: " (and the reader's own "<name>: "), which the title already says
  const name = basename(path);
  const after = withNames(error.message, [path]).replace(/^cannot read [^:]+: /, "");
  const why = after.startsWith(`${name}: `) ? after.slice(name.length + 2) : after;
  const plain = `${why.charAt(0).toUpperCase()}${why.slice(1)}${/[.!?]$/.test(why) ? "" : "."}`;
  // a reason that says what to copy is the whole remedy; any other gets the usual checks
  if (reason === "missing-part" || /\bcopy\b/i.test(why)) return { title, message: plain, settings: null };
  return { title, message: `${plain} Check that it is a supported microscope format and has finished copying.`, settings: null };
}

/**
 * A stack that could not be opened, in one plain sentence for its one cause: missing (by
 * name, where it was last seen, the full path on hover), refused by the system (what to allow,
 * and the settings to open), or unreadable (`stackFailure`). Then what to do: look for it in the
 * Library, or put it away.
 */
export function StackError({ path, error }: { path: string; error: Error }) {
  const navigate = useNavigate();
  const close = () => useApp.getState().openStack(null);
  const where = lastSeen(path);
  const failure = isMissing(error) ? null : stackFailure(path, error);
  const settings = failure?.settings;
  const actions = (
    <div className={s.errorActions}>
      {settings && <Button onClick={() => void host.openExternal(settings)}>Open System Settings</Button>}
      <Button variant={settings ? "quiet" : undefined} onClick={() => navigate("/", { state: { library: isMissing(error) ? null : dirname(path) } })}>
        Show Library
      </Button>
      <Button variant="quiet" onClick={close}>
        Close {shownName(path)}
      </Button>
    </div>
  );
  if (!failure)
    return (
      <div title={path}>
        <EmptyState title={`${shownName(path)} is missing`} action={actions}>
          {where ? `Last seen in ${where}. ` : ""}It was moved, renamed or deleted since it was opened.
        </EmptyState>
      </div>
    );
  return (
    <div title={path}>
      <EmptyState title={failure.title} action={actions}>
        {failure.message}
      </EmptyState>
    </div>
  );
}
