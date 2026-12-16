import { useState } from "react";
import { isDataFolderRefusal } from "@/api/client";
import type { DataAnswer } from "@/api/types";
import { basename, dirname } from "@/lib/format";
import { DataFolderAsk } from "./DataFolderAsk";

type Asked = { text: string; outputs: string[]; call: (answer: DataAnswer) => Promise<void> };

/**
 * A repeat or a re-run of a run writes new folders beside it; when they lie in the user's data the server asks first
 * (`dataguard.guard_new_outputs`), whatever the run's own folder was agreed to. `attempt(call)` runs `call` unanswered;
 * on that question it keeps it, and `asking` shows it: writing there sends the very folders it named, keeping them with
 * the app's runs sends `in_runs`. Any other failure goes to `onError`.
 */
export function useDataAsk(onError: (e: unknown) => void) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const [busy, setBusy] = useState(false);
  const attempt = async (call: Asked["call"], answer: DataAnswer = {}) => {
    setBusy(true);
    try {
      await call(answer);
      setAsked(null);
    } catch (e) {
      setAsked(isDataFolderRefusal(e) ? { text: e.message, outputs: e.outputs, call } : null);
      if (!isDataFolderRefusal(e)) onError(e);
    } finally {
      setBusy(false);
    }
  };
  const asking = asked && (
    <DataFolderAsk
      text={asked.text}
      folder={basename(dirname(asked.outputs[0] ?? ""))}
      busy={busy}
      onWrite={() => void attempt(asked.call, { confirm_output: asked.outputs })}
      onKeep={() => void attempt(asked.call, { in_runs: true })}
    />
  );
  return { attempt, asking };
}
