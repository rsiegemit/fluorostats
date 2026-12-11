import clsx from "clsx";
import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useTooltip } from "./Tooltip";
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
 * the label or the control takes keyboard focus, and always read out as the control's
 * description by screen readers.
 */
export function Hint({ help, anchor, children }: HintProps) {
  const descId = useId();
  const t = useTooltip(anchor, help, "top");
  if (!help) return <>{children({ onPointerEnter: () => {}, onPointerLeave: () => {} })}</>;
  return (
    <DescribedBy.Provider value={descId}>
      <div className={s.hintScope} onFocus={(e) => t.focus(e.target)} onBlur={t.hide} onPointerDown={t.hide}>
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
}

/** Whether the element's text is cut by its width (an inline row's label, one line with an ellipsis). */
function useCut(ref: RefObject<HTMLElement>, text: string): boolean {
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setCut(el.scrollWidth > el.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, [ref, text]);
  return cut;
}

/** A labelled setting. Its help is a hint on the label, not a line under the control; a label cut
    to the row's one line is read whole at the head of that hint. */
export function Field({ label, help, htmlFor, children, inline = true }: FieldProps) {
  const labelRef = useRef<HTMLDivElement>(null);
  const cut = useCut(labelRef, label) && inline;
  const hint = cut ? (
    <>
      <strong>{label}.</strong>
      {help ? <> {help}</> : null}
    </>
  ) : (
    help
  );
  return (
    <Hint help={hint} anchor={labelRef}>
      {(hover) => (
        <div className={clsx(s.field, inline && s.inline)}>
          <div ref={labelRef} className={s.labelBox} {...hover}>
            <label className={s.label} htmlFor={htmlFor}>
              {label}
            </label>
          </div>
          <div className={s.control}>{children}</div>
        </div>
      )}
    </Hint>
  );
}
