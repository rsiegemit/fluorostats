import { useEffect, useId, useRef } from "react";
import { Button, Notice, NoticeActions } from "@/components";
import { APP_NAME } from "@/lib/appName";

const TITLE = "Write into your data?";

/**
 * The server's question when a run would write into the data it reads (`text`, naming the folder): write into `folder`,
 * or keep it with the app's runs. It answers the Run press, so it is an alert dialog brought into view with focus on
 * its safe answer (keeping the data untouched), offered first.
 */
export function DataFolderAsk({ text, folder, busy, onWrite, onKeep }: { text: string; folder: string; busy: boolean; onWrite: () => void; onKeep: () => void }) {
  const id = useId();
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    keep.current?.scrollIntoView?.({ block: "nearest" });
    keep.current?.focus();
  }, [text]);
  return (
    <div role="alertdialog" aria-label={TITLE} aria-describedby={id}>
      <Notice title={TITLE}>
        <span id={id}>{text}</span>
        <NoticeActions alert>
          <Button size="sm" ref={keep} onClick={onKeep}>
            Keep with {APP_NAME}'s runs
          </Button>
          <Button size="sm" loading={busy} onClick={onWrite}>
            Write into “{folder}”
          </Button>
        </NoticeActions>
      </Notice>
    </div>
  );
}
