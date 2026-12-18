import clsx from "clsx";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import { colourName, SERIES_NAMES, seriesHex, seriesName, seriesVar } from "@/lib/color";
import type { Action } from "./model";
import s from "./ConditionRow.module.css";
import type { Condition } from "./draft";

/** One choice in the colour menu: its name as read out, the colour its swatch shows, and what choosing it does. */
interface Choice {
  key: string;
  name: string;
  colour: string;
  checked: boolean;
  choose: () => void;
}

/** The arrow keys' step through `n` choices from `at`, or undefined for any other key. */
const stepOf = (key: string, at: number, n: number) => ({ ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: n - 1 })[key];

/**
 * The menu's choices: the colour the run draws the condition in when it is none of the slots (its step of an ordered series,
 * or its turn past the colours), named as it is drawn and ticked, so the menu never ticks a colour the dot is not (design r4
 * R4-6); then every slot, the one chosen ticked.
 */
export function colourChoices(c: Pick<Condition, "color" | "colorChosen">, hex: string | undefined, slots: readonly string[], choose: (i: number) => void, auto: () => void): Choice[] {
  const drawn = hex?.toLowerCase();
  // only once the palette is read: before, every swatch would differ from the colour drawn
  const own = !!drawn && !!slots[c.color] && !c.colorChosen && drawn !== slots[c.color]!.toLowerCase();
  const first: Choice[] = own ? [{ key: "auto", name: `${colourName(drawn, slots) || "As drawn"} (automatic)`, colour: drawn, checked: true, choose: auto }] : [];
  return [...first, ...SERIES_NAMES.map((name, i) => ({ key: name, name, colour: seriesVar(i), checked: !own && c.color === i, choose: () => choose(i) }))];
}

/** The open choice of colours: a radio group, focus on the ticked one. */
function Swatches({ group, label, choices, onChosen }: { group: RefObject<HTMLSpanElement>; label: string; choices: Choice[]; onChosen: (byKeyboard: boolean) => void }) {
  return (
    <span ref={group} className={s.colors} role="radiogroup" aria-label={label}>
      {choices.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={o.checked}
          // named by its title alone, the tooltip a pointer sees: a label beside it made the title its description too, read
          // out twice ("Gold (automatic), Gold (automatic)": design r5 R5-6)
          title={o.name}
          tabIndex={o.checked ? 0 : -1}
          className={clsx(s.dotButton, s.swatch, o.checked && s.swatchOn)}
          data-mark
          style={{ "--dot": o.colour } as CSSProperties}
          // a click that is a key's (Enter or Space on the swatch) has no pointer: its detail is 0
          onClick={(e) => {
            o.choose();
            onChosen(e.detail === 0);
          }}
        />
      ))}
    </span>
  );
}

/** Closing the menu hands focus back to the dot: with its ring when a key closed it, whatever the engine's own guess from what came
    before (Firefox kept no ring after Escape on a menu a pointer had opened), and not when a pointer did. WebKit has no
    `focus({ focusVisible })`, so the ring is also drawn by `data-keyfocus` (`keyFocus`), until focus leaves the dot or a pointer presses it. */
function useDotFocus(trigger: RefObject<HTMLButtonElement>, setOpen: (open: boolean) => void) {
  const [keyFocus, setKeyFocus] = useState(false);
  const close = useCallback(
    (byKeyboard: boolean) => {
      setOpen(false);
      setKeyFocus(byKeyboard);
      trigger.current?.focus({ focusVisible: byKeyboard } as FocusOptions);
    },
    [trigger, setOpen],
  );
  return { keyFocus, setKeyFocus, close };
}

/**
 * The condition's colour: a dot, or (when the analysis draws conditions in their colours) a
 * choice of the series. Open, focus is on the ticked colour; the arrows move through them,
 * choosing as they go; Enter, a click, Escape or a press outside closes it back to the dot.
 */
export function ColorDot({ condition: c, dispatch, colorable, hex }: { condition: Condition; dispatch: (a: Action) => void; colorable: boolean; hex?: string }) {
  // the colour the board and the figures draw it in (`draftColors`), its series slot until the palette is read
  const shown = hex || seriesVar(c.color);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const group = useRef<HTMLSpanElement>(null);
  const { keyFocus, setKeyFocus, close } = useDotFocus(trigger, setOpen);
  useEffect(() => {
    if (!open) return;
    group.current?.querySelector<HTMLElement>("[aria-checked='true']")?.focus();
    const away = (e: PointerEvent) => !trigger.current?.parentElement?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  if (!colorable) return <span className={s.dot} data-mark style={{ background: shown }} aria-hidden="true" />;

  const label = `Colour of ${c.name || "this condition"}`;
  const choices = colourChoices(
    c,
    hex,
    seriesHex(),
    (i) => dispatch({ type: "setColor", id: c.id, color: i }),
    () => dispatch({ type: "autoColor", id: c.id }),
  );
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && open) {
      e.stopPropagation();
      close(true);
    }
    const at = choices.findIndex((o) => o.checked);
    const to = open ? stepOf(e.key, at, choices.length) : undefined;
    if (to === undefined) return;
    e.preventDefault();
    const next = (to + choices.length) % choices.length;
    choices[next]!.choose();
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
        data-keyfocus={keyFocus || undefined}
        onBlur={() => setKeyFocus(false)}
        onPointerDown={() => setKeyFocus(false)}
        onClick={() => setOpen(!open)}
      />
      {open && <Swatches group={group} label={label} choices={choices} onChosen={close} />}
    </span>
  );
}
