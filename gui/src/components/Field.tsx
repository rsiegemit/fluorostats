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
  /** The setting's name, which the panel's help line puts before the help. */
  label?: string;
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
export function Hint({ help, label, anchor, children }: HintProps) {
  const descId = useId();
  const t = useTooltip(anchor, help, "top");
  const line = useFocusHelp();
  // the keyboard's focus is said in the panel's line when there is one on screen: a tooltip would cover the rows above
  const onFocus = (e: FocusEvent<HTMLElement>) => {
    if (!line) return t.focus(e.target);
    if (!keyboardFocus(e.target)) return;
    if (!line.show({ label, help })) return t.focus(e.target);
    // the line takes its room over the foot: the list above shrinks by it, and the control must stay in view
    const el = e.target;
    requestAnimationFrame(() => el.scrollIntoView?.({ block: "nearest" }));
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
    <Hint help={help} label={label} anchor={labelRef}>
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
