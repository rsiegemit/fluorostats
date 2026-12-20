import clsx from "clsx";
import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import s from "./FocusHelp.module.css";

/** Where the help of a control the keyboard is on is shown: a line over the foot of a settings panel, never in a row, so no row
    moves between a press and its release. It names the setting it speaks of, and takes no room while no setting has the focus.
    Without one (a dialog), the help is a tooltip. */
interface Host {
  /** Say `help` of the setting `label` in the line; false when there is no line on screen to say it in. */
  show: (say: Said) => boolean;
  clear: () => void;
}

/** What the line says: the setting's name, then its help. */
export interface Said {
  label?: string;
  help: ReactNode;
}

const HostContext = createContext<Host | null>(null);
const HelpContext = createContext<Said | null>(null);
const LineContext = createContext<RefObject<HTMLParagraphElement> | null>(null);

/** The control a settings panel's `FocusHelpLine` speaks for: its `Hint`s send it their help on keyboard focus. */
export const useFocusHelp = () => useContext(HostContext);

export function FocusHelpProvider({ children }: { children: ReactNode }) {
  const line = useRef<HTMLParagraphElement>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const host = useMemo<Host>(
    () => ({
      show: (say) => {
        const shown = !!line.current && getComputedStyle(line.current).display !== "none";
        if (shown) setSaid(say);
        return shown;
      },
      clear: () => setSaid(null),
    }),
    [],
  );
  // The line takes its room over the foot and the list above shrinks by it: the control the keyboard is on is kept in view as the
  // line is drawn, in the same turn as the focus. A scroll left for the next frame leaves the control under the line until then.
  useLayoutEffect(() => {
    if (said) (document.activeElement as HTMLElement | null)?.scrollIntoView?.({ block: "nearest" });
  }, [said]);
  return (
    <HostContext.Provider value={host}>
      <LineContext.Provider value={line}>
        <HelpContext.Provider value={said}>{children}</HelpContext.Provider>
      </LineContext.Provider>
    </HostContext.Provider>
  );
}

/** The help of the setting the keyboard is on, under its name (empty, and no taller than nothing, while no setting has the focus).
    Hidden from assistive technology: the control itself already reads the same sentence as its description. */
export function FocusHelpLine({ className }: { className?: string }) {
  const said = useContext(HelpContext);
  const line = useContext(LineContext);
  return (
    <p ref={line} className={clsx(s.line, className)} aria-hidden="true" data-focus-help="">
      {said && (
        <>
          {said.label && <span className={s.name}>{said.label}</span>} {said.help}
        </>
      )}
    </p>
  );
}
