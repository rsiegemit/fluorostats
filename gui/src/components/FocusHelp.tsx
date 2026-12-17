import clsx from "clsx";
import { createContext, useContext, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import s from "./FocusHelp.module.css";

/** Where the help of a control the keyboard is on is shown: a line of constant height at the foot of a settings panel, never
    in a row, so nothing moves between a press and its release. Without one (a dialog), the help is a tooltip. */
interface Host {
  /** Say `help` in the line; false when there is no line on screen to say it in. */
  show: (help: ReactNode) => boolean;
  clear: () => void;
}

const HostContext = createContext<Host | null>(null);
const HelpContext = createContext<ReactNode>(null);
const LineContext = createContext<RefObject<HTMLParagraphElement> | null>(null);

/** The control a settings panel's `FocusHelpLine` speaks for: its `Hint`s send it their help on keyboard focus. */
export const useFocusHelp = () => useContext(HostContext);

export function FocusHelpProvider({ children }: { children: ReactNode }) {
  const line = useRef<HTMLParagraphElement>(null);
  const [help, setHelp] = useState<ReactNode>(null);
  const host = useMemo<Host>(
    () => ({
      show: (text) => {
        const shown = !!line.current && getComputedStyle(line.current).display !== "none";
        if (shown) setHelp(text);
        return shown;
      },
      clear: () => setHelp(null),
    }),
    [],
  );
  return (
    <HostContext.Provider value={host}>
      <LineContext.Provider value={line}>
        <HelpContext.Provider value={help}>{children}</HelpContext.Provider>
      </LineContext.Provider>
    </HostContext.Provider>
  );
}

/** The help of the setting the keyboard is on, in two lines' room that is always there (empty when no setting has the focus).
    Hidden from assistive technology: the control itself already reads the same sentence as its description. */
export function FocusHelpLine({ className }: { className?: string }) {
  const help = useContext(HelpContext);
  const line = useContext(LineContext);
  return (
    <p ref={line} className={clsx(s.line, className)} aria-hidden="true" data-focus-help="">
      {help}
    </p>
  );
}
