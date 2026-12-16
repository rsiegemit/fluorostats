import { Button, NoticeActions } from "@/components";
import type { NestMode } from "./fill";
import { fillChoices } from "./fillOptions";
import type { Nesting } from "./useSetupSources";

/** The other ways to read the folder (`fillChoices`), as quiet buttons after the fill's notes: an unstyled button read as
    a grey block, like selected text (r13 walk-2 L2). */
export function FillChoices({ nesting, onFill }: { nesting: Nesting; onFill: (mode: NestMode) => void }) {
  const choices = fillChoices(nesting);
  if (!choices.length) return null;
  return (
    <NoticeActions>
      {choices.map((c) => (
        <Button key={c.mode} size="sm" variant="quiet" onClick={() => onFill(c.mode)}>
          {c.label}
        </Button>
      ))}
    </NoticeActions>
  );
}
