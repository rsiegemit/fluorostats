import { createContext, useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { ICON_LG } from "./icon";
import { IconButton } from "./Button";
import { useReturnFocus } from "./useReturnFocus";
import { tabStops } from "./usePopover";
import s from "./Dialog.module.css";

interface DialogProps {
  title: string;
  /** One sentence under the title. */
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** The buttons at the bottom (e.g. Cancel and Run). */
  footer?: ReactNode;
  /** Wider than a form: true for a table or a preview; "three" for three columns of cards (the keyboard sheet). */
  wide?: boolean | "three";
  /** A sheet slides in at the right edge, full height under the top bar; a dialog sits centred. */
  sheet?: boolean;
  /** Names the body as a region a keyboard can focus and scroll (WCAG 2.1.1), for a body of
      reading or a preview with nothing focusable in it. */
  scrollLabel?: string;
}

/** Whether a control is drawn inside a dialog: a chooser there is part of the dialog, never a second window in it
    (no close button of its own, no shadow). */
export const InDialog = createContext(false);

/** A modal panel: opens when mounted, closes on Esc, the close button or a click on the backdrop;
    focus then goes back to the control that opened it. */
export function Dialog({ title, subtitle, onClose, children, footer, wide, sheet, scrollLabel }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useReturnFocus();
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={sheet ? s.sheet : wide ? `${s.dialog} ${wide === "three" ? s.three : s.wide}` : s.dialog}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
          return;
        }
        // Tab wraps inside the dialog (last control to first, and back), so the <dialog> itself, which
        // WebKit would otherwise make a stop, never takes focus without a ring
        const d = ref.current;
        if (e.key !== "Tab" || !d || e.defaultPrevented) return;
        const stops = tabStops(d);
        const from = e.target as HTMLElement;
        const to = e.shiftKey ? (from === stops[0] || from === d ? stops[stops.length - 1] : null) : from === stops[stops.length - 1] || from === d ? stops[0] : null;
        if (to) {
          e.preventDefault();
          to.focus();
        }
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current) onClose(); // a click on the backdrop
      }}
    >
      <div className={s.panel}>
        <div className={s.head}>
          <div>
            <h2 id={titleId} className={s.title}>
              {title}
            </h2>
            {subtitle && <p className={s.subtitle}>{subtitle}</p>}
          </div>
          <IconButton size="sm" label="Close" icon={<X {...ICON_LG} />} onClick={onClose} />
        </div>
        <InDialog.Provider value>
          {scrollLabel ? (
            <div className={s.body} role="region" aria-label={scrollLabel} tabIndex={0}>
              {children}
            </div>
          ) : (
            <div className={s.body}>{children}</div>
          )}
        </InDialog.Provider>
        {/* a div, not <footer>: inside a dialog a footer would be a second page footer (contentinfo) */}
        {footer && <div className={s.foot}>{footer}</div>}
      </div>
    </dialog>
  );
}
