import { Button, Notice, NoticeActions } from "@/components";
import { APP_NAME } from "@/lib/appName";

/** The server's question when a run would write into the data it reads (`text`, naming the folder): write into `folder`, or keep it with the app's runs. */
export function DataFolderAsk({ text, folder, busy, onWrite, onKeep }: { text: string; folder: string; busy: boolean; onWrite: () => void; onKeep: () => void }) {
  return (
    <Notice title="Write into your data?">
      {text}
      <NoticeActions>
        <Button size="sm" loading={busy} onClick={onWrite}>
          Write into “{folder}”
        </Button>
        <Button size="sm" onClick={onKeep}>
          Keep with {APP_NAME}'s runs
        </Button>
      </NoticeActions>
    </Notice>
  );
}
