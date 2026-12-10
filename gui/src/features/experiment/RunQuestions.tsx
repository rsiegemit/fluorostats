import { useEffect, useRef } from "react";
import { Notice } from "@/components";
import { basename, listed } from "@/lib/format";
import type { OddChannels } from "./useChannelCheck";
import type { LabelFile, Unblanked } from "./useRunQuestions";
import s from "./RunPanel.module.css";

/** The first answer of a question takes the focus when it shows, so the keyboard is where the choice is. */
function useFirstAnswer() {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return first;
}

/**
 * Run's question about stacks whose channel names show no live or dead dye (a DAPI stack among
 * Live/Dead stacks): keeping them out of the statistics is offered first (they are still measured
 * and listed, as extra fields), and nothing counts them without a click.
 */
export function ChannelsQuestion({ odd, onKeepOut, onRun }: { odd: readonly OddChannels[]; onKeepOut: () => void; onRun: () => void }) {
  const first = useFirstAnswer();
  const one = odd.length === 1;
  return (
    <Notice>
      <span id="run-channels">{`${one ? odd[0]!.label : `${odd.length} stacks`} would be measured on the wrong channels.`}</span>
      <ul className={s.askList} aria-label="Stacks with other channels">
        {odd.map((o) => (
          <li key={o.stackId}>{o.sentence}</li>
        ))}
      </ul>
      <span className={s.answers}>
        <button ref={first} type="button" className={s.link} onClick={onKeepOut}>
          {one ? "Keep it out of the statistics" : "Keep them out of the statistics"}
        </button>{" "}
        <button type="button" className={s.link} onClick={onRun}>
          {one ? "Count it anyway" : "Count them anyway"}
        </button>
      </span>
    </Notice>
  );
}

/**
 * Run's question about files named like label images or masks (ground truth for scoring a segmentation, not
 * samples): leaving them out is offered first, and nothing measures or drops them without a click, at every run.
 */
export function LabelsQuestion({ files, onLeaveOut, onMeasure }: { files: readonly LabelFile[]; onLeaveOut: () => void; onMeasure: () => void }) {
  const first = useFirstAnswer();
  const one = files.length === 1;
  const beside = files.filter((f) => f.beside).length;
  return (
    <Notice>
      <span id="run-labels">
        {`${one ? basename(files[0]!.path) : `${files.length} files`} ${one ? "looks" : "look"} like ${one ? "a label image or mask" : "label images or masks"}: ground truth to score a segmentation against, not ${one ? "a sample" : "samples"}.`}
        {beside > 0 ? ` ${beside === files.length ? (one ? "It is" : "Each is") : `${beside} of them ${beside === 1 ? "is" : "are"}`} beside the image ${beside === 1 ? "it labels" : "they label"}.` : ""}
      </span>
      {!one && (
        <ul className={s.askList} aria-label="Files named like label images">
          {files.map((f) => (
            <li key={f.path}>{basename(f.path)}</li>
          ))}
        </ul>
      )}
      <span className={s.answers}>
        <button ref={first} type="button" className={s.link} onClick={onLeaveOut}>
          {one ? "Leave it out" : "Leave them out"}
        </button>{" "}
        <button type="button" className={s.link} onClick={onMeasure}>
          {one ? "Measure it as a sample" : "Measure them as samples"}
        </button>
      </span>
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
