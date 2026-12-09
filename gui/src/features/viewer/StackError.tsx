import { useNavigate } from "react-router-dom";
import { useApp } from "@/app/store";
import { Button, EmptyState } from "@/components";
import { basename, dirname } from "@/lib/format";
import { isMissing, lastSeen, shownName, withNames } from "@/lib/missing";
import s from "./Viewer.module.css";

/**
 * A stack that could not be opened, in one plain sentence for its one cause: missing (by
 * name, where it was last seen, the full path on hover), or unreadable (the reader's
 * reason, with paths said by name). Then what to do: look for it in the Library, or put it away.
 */
export function StackError({ path, error }: { path: string; error: Error }) {
  const navigate = useNavigate();
  const close = () => useApp.getState().openStack(null);
  const where = lastSeen(path);
  const actions = (
    <div className={s.errorActions}>
      <Button onClick={() => navigate("/", { state: { library: isMissing(error) ? null : dirname(path) } })}>Show the Library</Button>
      <Button variant="quiet" onClick={close}>
        Close {shownName(path)}
      </Button>
    </div>
  );
  if (isMissing(error))
    return (
      <div title={path}>
        <EmptyState title={`${shownName(path)} is missing`} action={actions}>
          {where ? `Last seen in ${where}. ` : ""}It was moved, renamed or deleted since it was opened.
        </EmptyState>
      </div>
    );
  return (
    <div title={path}>
      <EmptyState title={`${basename(path)} could not be read`} action={actions}>
        {withNames(error.message, [path])}. Check that it is a supported microscope format and has finished copying.
      </EmptyState>
    </div>
  );
}
