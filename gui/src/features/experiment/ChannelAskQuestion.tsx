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
  const menus = useRef<HTMLDivElement>(null);
  // the answer to give first: the button, or, with a channel still to choose, its menu
  useEffect(() => (first.current?.disabled ? menus.current?.querySelector("select") : first.current)?.focus(), []);
  const id = useId();
  // a setting with no guess (`guess` null) waits for a choice
  const [chosen, setChosen] = useState<Record<string, number | null>>(() => Object.fromEntries(ask.settings.map((st) => [st.name, st.guess])));
  const answer = Object.entries(chosen).flatMap(([name, v]) => (v === null ? [] : [[name, v] as const]));
  const complete = answer.length === ask.settings.length;
  const one = ask.settings.length === 1;
  const names = ask.channels.map((c) => c.name).join(", ");
  return (
    <Notice>
      <span id={`${id}-q`}>{`No channel name (${names}) shows ${asked(ask)}, so the run would take ${one ? "it" : "them"} by position, a guess. Which ${one ? "channel is it" : "are they"}?`}</span>
      <div className={s.askList} ref={menus}>
        {ask.settings.map((st) => (
          <Field key={st.name} label={st.label} htmlFor={`${id}-${st.name}`}>
            <Select id={`${id}-${st.name}`} value={chosen[st.name] === null ? "" : String(chosen[st.name])} onChange={(e) => setChosen((c) => ({ ...c, [st.name]: Number(e.target.value) }))}>
              {chosen[st.name] === null && (
                <option value="" disabled>
                  Choose a channel
                </option>
              )}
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
        <Button size="sm" ref={first} disabled={!complete} onClick={() => onAnswer(Object.fromEntries(answer))} aria-describedby={`${id}-q`}>
          {one ? "Use this channel" : "Use these channels"}
        </Button>
      </NoticeActions>
    </Notice>
  );
}
