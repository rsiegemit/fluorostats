import { useEffect, useRef } from "react";
import { Notice } from "@/components";
import s from "./RunPanel.module.css";

/**
 * Run's question when depth would be measured from the first slice of stacks that seem to
 * start above the gel: that inflates their area under the curve, so the run waits for an answer.
 */
export function SurfaceQuestion({ n, onDetect, onRun }: { n: number; onDetect: () => void; onRun: () => void }) {
  // the question answers the Run press: focus moves to its first answer
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <Notice>
      <span id="run-surface">
        {n === 1 ? "1 stack seems" : `${n} stacks seem`} to start above the gel. Taken from the first slice, depth also measures what is above the gel and inflates the area under the curve.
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
