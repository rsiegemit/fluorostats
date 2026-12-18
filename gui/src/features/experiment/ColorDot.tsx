import clsx from "clsx";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import { colourName, SERIES_COUNT, SERIES_NAMES, seriesName, seriesVar } from "@/lib/color";
import type { Action } from "./model";
import s from "./ConditionRow.module.css";
import type { Condition } from "./draft";

/** The arrow keys' step through the colours, or undefined for any other key. */
const stepOf = (key: string, at: number) => ({ ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: SERIES_COUNT - 1 })[key];

/** The open choice of colours: a radio group, focus on the chosen one. */
function Swatches({ group, label, chosen, onChoose }: { group: RefObject<HTMLSpanElement>; label: string; chosen: number; onChoose: (i: number) => void }) {
  return (
    <span ref={group} className={s.colors} role="radiogroup" aria-label={label}>
      {SERIES_NAMES.map((name, i) => (
        <button
          key={name}
          type="button"
          role="radio"
          aria-checked={chosen === i}
          aria-label={name}
          title={name}
          tabIndex={chosen === i ? 0 : -1}
          className={clsx(s.dotButton, s.swatch, chosen === i && s.swatchOn)}
          data-mark
          style={{ "--dot": seriesVar(i) } as CSSProperties}
          onClick={() => onChoose(i)}
        />
      ))}
    </span>
  );
}

/**
 * The condition's colour: a dot, or (when the analysis draws conditions in their colours) a
 * choice of the series. Open, focus is on the chosen colour; the arrows move through them,
 * choosing as they go; Enter, a click, Escape or a press outside closes it back to the dot.
 */
export function ColorDot({ condition: c, dispatch, colorable, hex }: { condition: Condition; dispatch: (a: Action) => void; colorable: boolean; hex?: string }) {
  // the colour the board and the figures draw it in (`draftColors`), its series slot until the palette is read
  const shown = hex || seriesVar(c.color);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const group = useRef<HTMLSpanElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);
  useEffect(() => {
    if (!open) return;
    group.current?.querySelector<HTMLElement>("[aria-checked='true']")?.focus();
    const away = (e: PointerEvent) => !trigger.current?.parentElement?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  if (!colorable) return <span className={s.dot} data-mark style={{ background: shown }} aria-hidden="true" />;

  const label = `Colour of ${c.name || "this condition"}`;
  const choose = (i: number) => dispatch({ type: "setColor", id: c.id, color: i });
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && open) {
      e.stopPropagation();
      close();
    }
    const to = open ? stepOf(e.key, c.color) : undefined;
    if (to === undefined) return;
    e.preventDefault();
    const next = (to + SERIES_COUNT) % SERIES_COUNT;
    choose(next);
    group.current?.querySelectorAll<HTMLElement>("[role='radio']")[next]?.focus();
  };
  return (
    <span className={s.colorPick} onKeyDown={onKey}>
      <button
        ref={trigger}
        type="button"
        className={s.dotButton}
        data-mark
        style={{ "--dot": shown } as CSSProperties}
        // named for the colour it is drawn in (a step of the ordered ramp, or its slot), never a slot it is not drawn in (desktop r46 AX-1)
        aria-label={`${label}: ${(hex && colourName(hex)) || seriesName(c.color)}`}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      {open && (
        <Swatches
          group={group}
          label={label}
          chosen={c.color}
          onChoose={(i) => {
            choose(i);
            close();
          }}
        />
      )}
    </span>
  );
}
