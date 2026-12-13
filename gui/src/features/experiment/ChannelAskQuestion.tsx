import { useEffect, useId, useRef, useState } from "react";
import { Button, Field, Notice, NoticeActions, Select } from "@/components";
import { listed } from "@/lib/format";
import type { ChannelAsk } from "./channelAsk";
import s from "./RunPanel.module.css";

/** "the live channel and the dead channel", "the channel to measure": the settings asked, in a sentence. */
const asked = (ask: ChannelAsk) => listed(ask.settings.map((st) => `the ${st.label.charAt(0).toLowerCase()}${st.label.slice(1)}`));

/**
 * Run's question when no channel name says which channel a setting left to Automatic takes (r15 ood L22): a menu of the
 * stack's channels for each, at the channel the run would take by position, and one answer that sets them for the run.
 */
export function ChannelAskQuestion({ ask, onAnswer }: { ask: ChannelAsk; onAnswer: (set: Record<string, number>) => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  const id = useId();
  const [chosen, setChosen] = useState<Record<string, number>>(() => Object.fromEntries(ask.settings.map((st) => [st.name, st.guess])));
  const one = ask.settings.length === 1;
  const names = ask.channels.map((c) => c.name).join(", ");
  return (
    <Notice>
      <span id={`${id}-q`}>{`No channel name (${names}) shows ${asked(ask)}, so the run would take ${one ? "it" : "them"} by position, a guess. Which ${one ? "channel is it" : "are they"}?`}</span>
      <div className={s.askList}>
        {ask.settings.map((st) => (
          <Field key={st.name} label={st.label} htmlFor={`${id}-${st.name}`}>
            <Select id={`${id}-${st.name}`} value={String(chosen[st.name])} onChange={(e) => setChosen((c) => ({ ...c, [st.name]: Number(e.target.value) }))}>
              {ask.channels.map((c) => (
                <option key={c.index} value={c.index}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        ))}
      </div>
      <NoticeActions alert>
        <Button size="sm" ref={first} onClick={() => onAnswer(chosen)} aria-describedby={`${id}-q`}>
          {one ? "Use this channel" : "Use these channels"}
        </Button>
      </NoticeActions>
    </Notice>
  );
}
