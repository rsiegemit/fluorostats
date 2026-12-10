import { useEffect, useRef, useState } from "react";
import { Notice } from "@/components";
import s from "./RunPanel.module.css";

/**
 * Whether Run asks about depth from the first slice: stacks seem to start above the sample
 * (`aboveGel`, empty once the surface is detected) and running from the first slice was not
 * already chosen for those stacks. `detect` switches the surface to "Detect automatically";
 * `accept` keeps the first slice for these stacks; each then calls `then`.
 */
export function useFirstSliceAsk(ex: { aboveGel?: readonly string[]; setSetting: (name: string, value: unknown) => unknown }) {
  const above = ex.aboveGel ?? [];
  const key = above.join("\n");
  const [accepted, setAccepted] = useState<string | null>(null);
  return {
    due: above.length > 0 && accepted !== key,
    n: above.length,
    detect: (then: () => void) => {
      ex.setSetting("surface", "detect");
      then();
    },
    accept: (then: () => void) => {
      setAccepted(key);
      then();
    },
  };
}

/**
 * Run's question when depth would be measured from the first slice of stacks that seem to
 * start above the sample: that inflates their area under the curve, so the run waits for an answer.
 */
export function SurfaceQuestion({ n, onDetect, onRun }: { n: number; onDetect: () => void; onRun: () => void }) {
  // the question answers the Run press: focus moves to its first answer
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <Notice>
      <span id="run-surface">
        {n === 1 ? "1 stack seems" : `${n} stacks seem`} to start above the sample. Taken from the first slice, depth also measures what is above the sample and inflates the area under the curve.
      </span>{" "}
      <span className={s.answers}>
        <button ref={first} type="button" className={s.link} onClick={onDetect} aria-describedby="run-surface">
          Detect the surface automatically
        </button>
        <button type="button" className={s.link} onClick={onRun} aria-describedby="run-surface">
          Run from the first slice
        </button>
      </span>
    </Notice>
  );
}
