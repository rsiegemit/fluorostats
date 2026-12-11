import { useEffect, useRef } from "react";
import { Button, Notice, NoticeActions } from "@/components";
import { basename, listed } from "@/lib/format";
import type { OddChannels } from "./useChannelCheck";
import type { Unblanked } from "./useRunQuestions";
import s from "./RunPanel.module.css";

/** The first answer of a question takes the focus when it shows, so the keyboard is where the choice is. */
function useFirstAnswer() {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return first;
}

/** " (channels: DAPI, Alexa Fluor 647)", or nothing when the file names none. */
const channelsOf = (o: OddChannels) => (o.channels.length ? ` (channels: ${o.channels.join(", ")})` : "");

/** What the server's channel note says of a stack the run will refuse for its channels (`viability.channel_note`). */
const CANNOT_MEASURE = "cannot be measured";

/** The channel question, saying what the run will do: refuse the stacks (a nuclear stain or transmitted light is all
    that is left for live or dead: counted anyway, the run skips them and says why), or take their channels by position. */
function channelsSentence(odd: readonly OddChannels[]): string {
  const one = odd.length === 1;
  const them = one ? "it" : "them";
  const refused = odd.every((o) => o.note.includes(CANNOT_MEASURE));
  const what = refused
    ? `${one ? "has" : "have"} no live and dead channel to measure (a nuclear stain or transmitted light is all that is left for one)`
    : "may be measured on the wrong channels";
  const anyway = refused ? ` (the run then skips ${them} and says why)` : "";
  return `${one ? `${odd[0]!.label}${channelsOf(odd[0]!)}` : `${odd.length} stacks`} ${what}: leave ${them} out of the run, count ${them} anyway${anyway}, or choose the live and dead channels in the settings.`;
}

/**
 * Run's question about stacks whose channel names show no live or dead dye and differ from the
 * others' (a DAPI stack among Live/Dead stacks): leaving them out of the run is offered first
 * (listed as left out, with why: they have no live and dead channel to measure), unless that would
 * leave out every counted stack (`all`): counting them comes first then. Nothing counts them without a click.
 */
export function ChannelsQuestion({ odd, all = false, onKeepOut, onRun }: { odd: readonly OddChannels[]; all?: boolean; onKeepOut: () => void; onRun: () => void }) {
  const first = useFirstAnswer();
  const one = odd.length === 1;
  const keepOut = (
    <Button key="out" size="sm" ref={all ? undefined : first} onClick={onKeepOut} aria-describedby="run-channels">
      Keep out
    </Button>
  );
  const count = (
    <Button key="count" size="sm" ref={all ? first : undefined} onClick={onRun} aria-describedby="run-channels">
      Count anyway
    </Button>
  );
  return (
    <Notice>
      <span id="run-channels">{channelsSentence(odd)}</span>
      {!one && (
        <ul className={s.askList} aria-label="Stacks with other channels">
          {odd.map((o) => (
            <li key={o.stackId}>{`${o.label}${channelsOf(o)}`}</li>
          ))}
        </ul>
      )}
      <NoticeActions alert>{all ? [count, keepOut] : [keepOut, count]}</NoticeActions>
    </Notice>
  );
}

/**
 * Run's question about files named like label images or masks (ground truth for scoring a segmentation, not
 * samples): leaving them out is offered first, and nothing measures or drops them without a click, at every run.
 */
export function LabelsQuestion({ files, onLeaveOut, onMeasure, conditionOf = new Map() }: { files: readonly string[]; onLeaveOut: () => void; onMeasure: () => void; conditionOf?: ReadonlyMap<string, string> }) {
  const first = useFirstAnswer();
  const one = files.length === 1;
  // by condition when they are in several: "Gel A: a_mask.tif and b_mask.tif"
  const by = new Map<string, string[]>();
  for (const f of files) by.set(conditionOf.get(f) ?? "", [...(by.get(conditionOf.get(f) ?? "") ?? []), basename(f)]);
  const items = by.size > 1 ? [...by].map(([c, names]) => (c ? `${c}: ${listed(names)}` : listed(names))) : files.map((f) => basename(f));
  return (
    <Notice>
      <span id="run-labels">
        {`${one ? basename(files[0]!) : `${files.length} files`} ${one ? "looks" : "look"} like ${one ? "a label image or mask" : "label images or masks"}: ground truth to score a segmentation against, not ${one ? "a sample" : "samples"}.`}
      </span>
      {!one && (
        <ul className={s.askList} aria-label="Files named like label images">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
      <NoticeActions>
        <Button size="sm" ref={first} onClick={onLeaveOut} aria-describedby="run-labels">
          {one ? "Leave it out" : "Leave them out"}
        </Button>
        <Button size="sm" onClick={onMeasure} aria-describedby="run-labels">
          {one ? "Measure it as a sample" : "Measure them as samples"}
        </Button>
      </NoticeActions>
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
  // each name quoted: a condition called "No blank" reads as a name, not as the sentence
  const names = listed(conditions.map((c) => `“${c.name}”`));
  return (
    <Notice>
      <span id="run-noBlank">
        {`${names} ${one ? "has" : "have"} no blank, while the other conditions have one: ${one ? "its" : "their"} background would not be subtracted, so comparing ${one ? "it" : "them"} with the others mixes two treatments.`}
      </span>{" "}
      <NoticeActions alert>
        <Button size="sm" ref={first} onClick={() => onShow(conditions[0]!.id)} aria-describedby="run-noBlank">
          {one ? `Choose a blank for ${conditions[0]!.name}` : `Show ${conditions[0]!.name}`}
        </Button>
        <Button size="sm" onClick={onRun} aria-describedby="run-noBlank">
          Run anyway
        </Button>
      </NoticeActions>
    </Notice>
  );
}
