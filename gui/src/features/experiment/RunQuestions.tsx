import { useEffect, useRef } from "react";
import { Button, Notice, NoticeActions } from "@/components";
import { listed } from "@/lib/format";
import type { OddChannels } from "./useChannelCheck";
import type { Unblanked } from "./useRunQuestions";
import s from "./RunPanel.module.css";

/** The first answer of a question takes the focus when it shows, so the keyboard is where the choice is. */
function useFirstAnswer() {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return first;
}

/**
 * Run's question about stacks whose channel names show no live or dead dye and differ from the
 * others' (a DAPI stack among Live/Dead stacks): keeping them out of the statistics is offered
 * first (they are still measured and listed, as extra fields), unless that would keep out every
 * counted stack (`all`): counting them comes first then. Nothing counts them without a click.
 */
export function ChannelsQuestion({ odd, all = false, onKeepOut, onRun }: { odd: readonly OddChannels[]; all?: boolean; onKeepOut: () => void; onRun: () => void }) {
  const first = useFirstAnswer();
  const one = odd.length === 1;
  const keepOut = (
    <Button key="out" size="sm" ref={all ? undefined : first} onClick={onKeepOut}>
      {one ? "Keep it out of the statistics" : "Keep them out of the statistics"}
    </Button>
  );
  const count = (
    <Button key="count" size="sm" ref={all ? first : undefined} onClick={onRun}>
      {one ? "Count it anyway" : "Count them anyway"}
    </Button>
  );
  return (
    <Notice>
      <span id="run-channels">{`${one ? odd[0]!.label : `${odd.length} stacks`} may be measured on the wrong channels: keep ${one ? "it" : "them"} out, count ${one ? "it" : "them"} anyway, or choose the live and dead channels in the settings.`}</span>
      <ul className={s.askList} aria-label="Stacks with other channels">
        {odd.map((o) => (
          <li key={o.stackId}>{o.sentence}</li>
        ))}
      </ul>
      <NoticeActions>{all ? [count, keepOut] : [keepOut, count]}</NoticeActions>
    </Notice>
  );
}

/**
 * Run's question when some conditions have a blank and others not: their background would be
 * treated two ways, so comparing them is not like for like. Showing the condition comes first.
 */
export function NoBlankQuestion({ conditions, onShow, onRun }: { conditions: readonly Unblanked[]; onShow: (id: string) => void; onRun: () => void }) {
  const first = useFirstAnswer();
  const one = conditions.length === 1;
  const names = listed(conditions.map((c) => c.name));
  return (
    <Notice>
      <span id="run-noBlank">
        {`${names} ${one ? "has" : "have"} no blank, while the other conditions have one: ${one ? "its" : "their"} background would not be subtracted, so comparing ${one ? "it" : "them"} with the others mixes two treatments.`}
      </span>{" "}
      <NoticeActions>
        <Button size="sm" ref={first} onClick={() => onShow(conditions[0]!.id)}>
          {one ? `Choose a blank for ${conditions[0]!.name}` : `Show ${conditions[0]!.name}`}
        </Button>
        <Button size="sm" onClick={onRun}>
          Run anyway
        </Button>
      </NoticeActions>
    </Notice>
  );
}
