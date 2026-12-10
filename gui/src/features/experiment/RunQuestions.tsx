import { useEffect, useRef } from "react";
import { Notice } from "@/components";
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
    <button key="out" ref={all ? undefined : first} type="button" className={s.link} onClick={onKeepOut}>
      {one ? "Keep it out of the statistics" : "Keep them out of the statistics"}
    </button>
  );
  const count = (
    <button key="count" ref={all ? first : undefined} type="button" className={s.link} onClick={onRun}>
      {one ? "Count it anyway" : "Count them anyway"}
    </button>
  );
  return (
    <Notice>
      <span id="run-channels">{`${one ? odd[0]!.label : `${odd.length} stacks`} may be measured on the wrong channels.`}</span>
      <ul className={s.askList} aria-label="Stacks with other channels">
        {odd.map((o) => (
          <li key={o.stackId}>{o.sentence}</li>
        ))}
      </ul>
      <span className={s.answers}>{all ? [count, " ", keepOut] : [keepOut, " ", count]}</span>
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
      <span className={s.answers}>
        <button ref={first} type="button" className={s.link} onClick={() => onShow(conditions[0]!.id)}>
          {one ? `Choose a blank for ${conditions[0]!.name}` : `Show ${conditions[0]!.name}`}
        </button>{" "}
        <button type="button" className={s.link} onClick={onRun}>
          Run anyway
        </button>
      </span>
    </Notice>
  );
}
