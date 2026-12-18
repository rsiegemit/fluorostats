import clsx from "clsx";
import { createContext, useContext, useId, useRef, type FocusEvent, type ReactNode, type RefObject } from "react";
import { useFocusHelp } from "./FocusHelp";
import { keyboardFocus, useTooltip } from "./Tooltip";
import s from "./Form.module.css";

/** The id of the help sentence for the control inside a Field, for its aria-describedby. */
const DescribedBy = createContext<string | undefined>(undefined);

/** The control's aria-describedby: its Field's help, when it has one. */
export const useFieldDescription = () => useContext(DescribedBy);

type HoverProps = { onPointerEnter: () => void; onPointerLeave: () => void };

interface HintProps {
  /** One sentence on what the setting does. Never shown under the row. */
  help?: ReactNode;
  /** The label the tooltip sits above. */
  anchor: RefObject<HTMLElement>;
  /** The row; spread the hover props on its label. */
  children: (label: HoverProps) => ReactNode;
}

/**
 * A setting's help, kept out of the layout: shown in a tooltip when the pointer rests on
 * the label, and, when the control takes keyboard focus, in the panel's help line (`FocusHelpLine`) or, where there is
 * none, in a tooltip; always read out as the control's description by screen readers.
 */
export function Hint({ help, anchor, children }: HintProps) {
  const descId = useId();
  const t = useTooltip(anchor, help, "top");
  const line = useFocusHelp();
  // the keyboard's focus is said in the panel's line when there is one on screen: a tooltip would cover the rows above
  const onFocus = (e: FocusEvent<HTMLElement>) => {
    if (!line) t.focus(e.target);
    else if (keyboardFocus(e.target) && !line.show(help)) t.focus(e.target);
  };
  const onBlur = () => {
    line?.clear();
    t.hide();
  };
  if (!help) return <>{children({ onPointerEnter: () => {}, onPointerLeave: () => {} })}</>;
  return (
    <DescribedBy.Provider value={descId}>
      <div className={s.hintScope} onFocus={onFocus} onBlur={onBlur} onPointerDown={t.hide}>
        {children({ onPointerEnter: t.hover, onPointerLeave: t.leave })}
        <span id={descId} className="visually-hidden">
          {help}
        </span>
        {t.node}
      </div>
    </DescribedBy.Provider>
  );
}

interface FieldProps {
  label: string;
  help?: ReactNode;
  htmlFor?: string;
  children: ReactNode;
  /** A row: label on the left, the control on the right. Otherwise the control sits under its label. */
  inline?: boolean;
  /** A word under the label on where the value came from ("Set from the stack"). */
  note?: string;
}

/** A labelled setting. Its help is a hint on the label, not a line under the control; a long
    label wraps to a second line, never cut. */
export function Field({ label, help, htmlFor, children, inline = true, note }: FieldProps) {
  const labelRef = useRef<HTMLDivElement>(null);
  return (
    <Hint help={help} anchor={labelRef}>
      {(hover) => (
        <div className={clsx(s.field, inline && s.inline)}>
          <div ref={labelRef} className={s.labelBox} {...hover}>
            <label className={s.label} htmlFor={htmlFor}>
              {label}
            </label>
            {note && <span className={s.note}>{note}</span>}
          </div>
          <div className={s.control}>{children}</div>
        </div>
      )}
    </Hint>
  );
}
