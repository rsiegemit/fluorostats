import clsx from "clsx";
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { shownNumber } from "@/lib/shownNumber";
import { announce } from "./Announcer";
import { Hint, useFieldDescription } from "./Field";
import s from "./Form.module.css";

/** A range input clicked or dragged takes the focus once the pointer lifts, as it does in Chromium: WebKit
    (the Mac app) leaves a clicked slider unfocused, so the arrow keys after a click would move nothing. On
    the pointer's release, not its press: WebKit's own mousedown handling, after a press handler, takes the
    focus away again from a control it does not focus by mouse. */
export const focusOnPress = (e: { currentTarget: HTMLElement }) => e.currentTarget.focus();

const round = (v: number, step: number) => {
  const decimals = Math.max(0, -Math.floor(Math.log10(step)));
  return Number(v.toFixed(Math.min(decimals + 1, 6)));
};

interface NumberInputProps {
  value: number;
  onChange: (v: number) => void;
  min?: number | null;
  max?: number | null;
  /** Whether `min` / `max` themselves are refused (the value must lie strictly inside). */
  open?: [boolean, boolean];
  step?: number | null;
  unit?: string | null;
  integer?: boolean;
  id?: string;
  "aria-label"?: string;
  width?: number;
  /** Plain text until hovered or focused: the value at the right of a slider's label row. */
  bare?: boolean;
  /** Shown but not settable; `aria-describedby` then names why (a Slider's `off`). */
  disabled?: boolean;
  "aria-describedby"?: string;
  /** What 0 reads as while the box is not being edited, where 0 turns the setting off ("Off"); no unit then. */
  zeroLabel?: string;
  /** A number typed with a word after it ("12 px"): whether the word names a unit this box can take. "own": this box's own unit, so
      the number is its value; a number: the value the number comes to in this box's unit; true: the caller took the number in
      another unit (it set it); false: no unit it knows. */
  acceptWord?: (word: string, n: number) => boolean | "own" | number;
  /** Told at each commit whether what was typed was refused (a word that is no unit of this box, or no number), so the row says why. */
  onRefused?: (refused: boolean) => void;
  /** What was typed was refused: the box is marked invalid (the row's own sentence on why is named in `aria-describedby`). */
  invalid?: boolean;
}

/** `v` as a setting takes it: held between `min` and `max`, whole for a count, to the step's decimals; null when it is no number or
    lies on a limit that is refused (`open`). */
function settled(v: number, { min, max, open, step, integer }: { min?: number | null; max?: number | null; open: [boolean, boolean]; step: number; integer?: boolean }): number | null {
  if (!Number.isFinite(v)) return null;
  const held = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
  const c = integer ? Math.round(held) : round(held, step);
  return (open[0] && min != null && c <= min) || (open[1] && max != null && c >= max) ? null : c;
}

/** "12 px" as its number and the word after it ("" for a plain number); null when the text is neither. */
function numberAndWord(text: string): { n: number; word: string } | null {
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([^\d\s.,+-].*?)?\s*$/i.exec(text);
  return m ? { n: Number(m[1]), word: m[2] ?? "" } : null;
}

type Limits = Parameters<typeof settled>[1];

/** What the text typed in a number box comes to: its value, null when it is no value, "refused" when it is no number or a word after
    it is no unit of this box, or "taken" when a unit typed after the number was the caller's to take (the row's other unit: it set
    the number itself). A unit word is kept (this box's own unit), worked out (the caller's number) or refused (any other). */
function typedValue(text: string, limits: Limits, acceptWord?: (word: string, n: number) => boolean | "own" | number): number | "taken" | "refused" | null {
  if (text.trim() === "") return null;
  const typed = numberAndWord(text);
  if (!typed) return "refused";
  if (!typed.word) return settled(typed.n, limits);
  const took = acceptWord?.(typed.word, typed.n);
  if (took === true) return "taken";
  const n = took === "own" ? typed.n : typeof took === "number" ? took : null;
  return n === null ? "refused" : settled(n, limits);
}

/** A number box that commits on Enter or blur and steps with arrow keys
    (Shift × 10). Invalid text reverts. */
export function NumberInput({ value, onChange, min, max, open = [false, false], step, unit, integer, id, width = 72, bare, disabled, zeroLabel, acceptWord, onRefused, invalid, ...aria }: NumberInputProps) {
  const [text, setText] = useState(String(value));
  const [editing, setEditing] = useState(false);
  // typed in since the box was entered: only then is the text a value to commit (the box shows the value to a few figures)
  const [dirty, setDirty] = useState(false);
  const describedBy = useFieldDescription();
  useEffect(() => setText(String(value)), [value]);
  const off = zeroLabel !== undefined && value === 0 && !editing;
  const shown = off ? zeroLabel : editing ? text : shownNumber(value);
  const st = step ?? (integer ? 1 : 0.1);
  const limits = { min, max, open, step: st, integer };
  const commit = () => {
    const c = typedValue(text, limits, acceptWord);
    onRefused?.(c === "refused");
    if (c === null || c === "taken" || c === "refused") return setText(String(value));
    setText(String(c));
    if (c !== value) onChange(c);
  };
  return (
    <span className={clsx(s.number, bare && s.bare)} style={bare ? undefined : { width }}>
      <input
        id={id}
        inputMode="decimal"
        value={shown}
        size={bare ? Math.max(2, shown.length) : undefined}
        aria-label={aria["aria-label"]}
        aria-invalid={invalid || undefined} aria-describedby={[describedBy, aria["aria-describedby"]].filter(Boolean).join(" ") || undefined}
        disabled={disabled}
        onChange={(e) => {
          setText(e.target.value);
          setEditing(true);
          setDirty(true);
        }}
        onFocus={(e) => {
          setEditing(true);
          onRefused?.(false);
          // a box that reads "Off" holds 0 once entered: typing replaces it
          const box = e.currentTarget;
          if (zeroLabel !== undefined) requestAnimationFrame(() => box.select());
        }}
        onBlur={() => {
          setEditing(false);
          if (dirty) commit();
          setDirty(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && dirty) {
            commit();
            setDirty(false);
          }
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const d = (e.key === "ArrowUp" ? 1 : -1) * st * (e.shiftKey ? 10 : 1);
            const next = settled(value + d, limits);
            if (next !== null) onChange(next);
          }
        }}
      />
      {unit && !off && <span className={s.unit}>{unit}</span>}
    </span>
  );
}

interface SliderProps extends Omit<NumberInputProps, "width" | "bare" | "onRefused"> {
  /** The accessible name of the track; the value box is "<label> value". */
  label: string;
  min: number;
  max: number;
  /** The words over the track; without them the row is the track and its value only. */
  heading?: ReactNode;
  /** One sentence on what the setting does, shown as a hint on the heading. */
  help?: ReactNode;
  /** What the two ends mean, e.g. "fainter" and "brighter"; added to the hint. */
  ends?: [string, string];
  /** The lowest and highest values a typed value may take (null: no bound); default the track's ends. */
  limits?: [number | null, number | null];
  /** Whether the limits themselves are refused. */
  open?: [boolean, boolean];
  /** Why the setting does not apply (another replaced it): said in the track's place, the value box disabled. */
  off?: string;
  /** What 0 reads as where it turns the setting off ("Off"), in the value box and to a screen reader. */
  zeroLabel?: string;
  /** A control to choose the unit with, after the value, in place of the unit's text (`unit` still names it to a screen reader). */
  unitControl?: ReactNode;
}

/** The hint: the help, then what the ends mean. */
const hintOf = (help: ReactNode, ends?: [string, string]): ReactNode =>
  ends ? (
    <>
      {help} {`Lower is ${ends[0]}; higher is ${ends[1]}.`}
    </>
  ) : (
    help
  );

/** What the row's number box refused (`onRefused`), said in the track's place until the box is entered again (a revert says nothing
    of why): announced, the box marked invalid and described by it, and the sentence scrolled clear of the panel's foot. */
function useRefusal(unit: string | null | undefined, id: string) {
  const [refused, setRefused] = useState(false);
  const note = useRef<HTMLParagraphElement>(null);
  const text = unit ? `Type a number in ${unit}` : "Type a number";
  useEffect(() => {
    if (refused) note.current?.scrollIntoView?.({ block: "nearest" });
  }, [refused]);
  return { refused, text, note, id: `${id}-refused`, onRefused: (r: boolean) => (setRefused(r), r && announce(text)) };
}

/** A settings slider: the heading on the left and the exact value on the right (type to set
    it), the track under them. Arrow keys step; Shift steps ten. */
export function Slider({ label, heading, help, value, onChange, min, max, step, unit, integer, ends, id, limits = [min, max], open, off, zeroLabel, unitControl, acceptWord }: SliderProps) {
  const auto = useId();
  const refusal = useRefusal(unit, id ?? auto);
  const why = `${id ?? auto}-off`;
  const head = useRef<HTMLDivElement>(null);
  const st = step ?? (integer ? 1 : (max - min) / 100);
  // the track may start on an open limit (e.g. 0 for a sensitivity): it never sends it
  const inside = (v: number) => !(open?.[0] && limits[0] != null && v <= limits[0]) && !(open?.[1] && limits[1] != null && v >= limits[1]);
  const pct = ((Math.min(Math.max(value, min), max) - min) / (max - min || 1)) * 100;
  const valueBox = <NumberInput id={id ?? auto} bare value={value} onChange={onChange} min={limits[0]} max={limits[1]} open={open} step={st} unit={unitControl ? undefined : unit} integer={integer} aria-label={`${label} value`} disabled={!!off} aria-describedby={off ? why : refusal.refused ? refusal.id : undefined} invalid={refusal.refused} zeroLabel={zeroLabel} acceptWord={acceptWord} onRefused={refusal.onRefused} />;
  return (
    <Hint help={help || ends ? hintOf(help, ends) : undefined} label={label} anchor={head}>
      {(hover) => (
        <div className={clsx(s.slider, heading != null && s.sliderRow)}>
          <div ref={head} className={s.sliderHead} {...hover}>
            {heading != null && (
              <label className={s.sliderLabel} htmlFor={id ?? auto}>
                {heading}
              </label>
            )}
            {unitControl ? <span className={s.valueUnit}>{valueBox}{unitControl}</span> : valueBox}
          </div>
          {/* in the track's place, so the form below does not move when another setting replaces this one */}
          {off || refusal.refused ? (
            <p id={off ? why : refusal.id} ref={refusal.note} className={s.sliderWhy}>
              {off ?? refusal.text}
            </p>
          ) : (
            <SliderTrack label={label} value={value} onChange={(v) => inside(v) && onChange(v)} min={min} max={max} step={st} pct={pct} unit={unit} zeroLabel={zeroLabel} />
          )}
        </div>
      )}
    </Hint>
  );
}

function SliderTrack({ label, value, onChange, min, max, step, pct, unit, zeroLabel }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step: number; pct: number; unit?: string | null; zeroLabel?: string }) {
  const describedBy = useFieldDescription();
  return (
    <input
      type="range"
      className={s.range}
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={label}
      // the value set, not the track's step it snaps to (1, never 1.008)
      aria-valuetext={value === 0 && zeroLabel !== undefined ? zeroLabel : unit ? `${shownNumber(value)} ${unit}` : shownNumber(value)}
      aria-describedby={describedBy}
      style={{ "--pct": `${pct}%` } as CSSProperties}
      onPointerUp={focusOnPress}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}
