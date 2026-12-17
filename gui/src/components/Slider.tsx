import clsx from "clsx";
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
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
}

/** A number box that commits on Enter or blur and steps with arrow keys
    (Shift × 10). Invalid text reverts. */
export function NumberInput({ value, onChange, min, max, open = [false, false], step, unit, integer, id, width = 72, bare, disabled, ...aria }: NumberInputProps) {
  const [text, setText] = useState(String(value));
  const describedBy = useFieldDescription();
  useEffect(() => setText(String(value)), [value]);
  const st = step ?? (integer ? 1 : 0.1);
  const clamp = (v: number) => {
    let out = v;
    if (min != null) out = Math.max(min, out);
    if (max != null) out = Math.min(max, out);
    return integer ? Math.round(out) : round(out, st);
  };
  const inside = (v: number) => !(open[0] && min != null && v <= min) && !(open[1] && max != null && v >= max);
  const commit = () => {
    const v = Number(text);
    const c = clamp(v);
    if (text.trim() === "" || !Number.isFinite(v) || !inside(c)) return setText(String(value));
    setText(String(c));
    if (c !== value) onChange(c);
  };
  return (
    <span className={clsx(s.number, bare && s.bare)} style={bare ? undefined : { width }}>
      <input
        id={id}
        inputMode="decimal"
        value={text}
        size={bare ? Math.max(2, text.length) : undefined}
        aria-label={aria["aria-label"]}
        aria-describedby={aria["aria-describedby"] ?? describedBy}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const d = (e.key === "ArrowUp" ? 1 : -1) * st * (e.shiftKey ? 10 : 1);
            const next = clamp(value + d);
            if (inside(next)) onChange(next);
          }
        }}
      />
      {unit && <span className={s.unit}>{unit}</span>}
    </span>
  );
}

interface SliderProps extends Omit<NumberInputProps, "width" | "bare"> {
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

/** A settings slider: the heading on the left and the exact value on the right (type to set
    it), the track under them. Arrow keys step; Shift steps ten. */
export function Slider({ label, heading, help, value, onChange, min, max, step, unit, integer, ends, id, limits = [min, max], open, off }: SliderProps) {
  const auto = useId();
  const why = `${id ?? auto}-off`;
  const head = useRef<HTMLDivElement>(null);
  const st = step ?? (integer ? 1 : (max - min) / 100);
  // the track may start on an open limit (e.g. 0 for a sensitivity): it never sends it
  const inside = (v: number) => !(open?.[0] && limits[0] != null && v <= limits[0]) && !(open?.[1] && limits[1] != null && v >= limits[1]);
  const pct = ((Math.min(Math.max(value, min), max) - min) / (max - min || 1)) * 100;
  const valueBox = <NumberInput id={id ?? auto} bare value={value} onChange={onChange} min={limits[0]} max={limits[1]} open={open} step={st} unit={unit} integer={integer} aria-label={`${label} value`} disabled={!!off} aria-describedby={off ? why : undefined} />;
  return (
    <Hint help={help || ends ? hintOf(help, ends) : undefined} anchor={head}>
      {(hover) => (
        <div className={clsx(s.slider, heading != null && s.sliderRow)}>
          <div ref={head} className={s.sliderHead} {...hover}>
            {heading != null && (
              <label className={s.sliderLabel} htmlFor={id ?? auto}>
                {heading}
              </label>
            )}
            {valueBox}
          </div>
          {/* in the track's place, so the form below does not move when another setting replaces this one */}
          {off ? (
            <p id={why} className={s.sliderWhy}>
              {off}
            </p>
          ) : (
            <SliderTrack label={label} value={value} onChange={(v) => inside(v) && onChange(v)} min={min} max={max} step={st} pct={pct} unit={unit} />
          )}
        </div>
      )}
    </Hint>
  );
}

function SliderTrack({ label, value, onChange, min, max, step, pct, unit }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step: number; pct: number; unit?: string | null }) {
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
      // the value set, not the track's step it snaps to (1, never 1.008: r40 L1)
      aria-valuetext={unit ? `${value} ${unit}` : String(value)}
      aria-describedby={describedBy}
      style={{ "--pct": `${pct}%` } as CSSProperties}
      onPointerUp={focusOnPress}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}
