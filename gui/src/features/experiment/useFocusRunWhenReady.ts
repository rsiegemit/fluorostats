import { useEffect, useRef, useState } from "react";

/** Once files are left out from the footer, focus waits on the status line (never dropped to the page
    or sent up to a heading) and moves to Run as soon as Run can be pressed. A new reason to wait,
    once the check has settled, ends the wait where it is. `block` is that settled reason, or null. */
export function useFocusRunWhenReady(ready: boolean, block: string | null, asking: string | null = null) {
  const status = useRef<HTMLDivElement>(null);
  const run = useRef<HTMLButtonElement>(null);
  // the reason Run waited when the files were left out; undefined while nothing waits
  const [waitingOn, setWaitingOn] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (waitingOn === undefined) return;
    if (ready) {
      run.current?.focus();
      setWaitingOn(undefined);
    } else if (block && block !== waitingOn) setWaitingOn(undefined);
  }, [ready, block, waitingOn]);
  // a question answered without running (closed, or its answer changed the experiment): focus returns to Run, or to
  // the status line while Run waits, never dropped to the page with the question's buttons
  const asked = useRef<string | null>(null);
  useEffect(() => {
    const was = asked.current;
    asked.current = asking;
    if (!was || asking) return;
    const lost = !document.activeElement || document.activeElement === document.body;
    if (lost) (ready && run.current ? run.current : status.current)?.focus();
  }, [asking, ready]);
  const onLeftOut = () => {
    setWaitingOn(block);
    status.current?.focus();
  };
  return { status, run, onLeftOut };
}
