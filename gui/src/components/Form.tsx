import clsx from "clsx";
import { useEffect, useId, useState, type ReactNode, type SelectHTMLAttributes } from "react";
import { ChevronDown } from "lucide-react";
import s from "./Form.module.css";

/** A labelled setting: label on the left, value control on the right, help below. */
export function Field({ label, help, htmlFor, children, inline = true }: { label: string; help?: ReactNode; htmlFor?: string; children: ReactNode; inline?: boolean }) {
  return (
    <div className={clsx(s.field, inline && s.inline)}>
      <label className={s.label} htmlFor={htmlFor}>
        {label}
      </label>
      <div className={s.control}>{children}</div>
      {help && <p className={s.help}>{help}</p>}
    </div>
  );
}

const round = (v: number, step: number) => {
  const decimals = Math.max(0, -Math.floor(Math.log10(step)) + (step < 1 ? 0 : 0));
  return Number(v.toFixed(Math.min(decimals + 1, 6)));
};

interface NumberInputProps {
  value: number;
  onChange: (v: number) => void;
  min?: number | null;
  max?: number | null;
  step?: number | null;
  unit?: string | null;
  integer?: boolean;
  id?: string;
  "aria-label"?: string;
  width?: number;
}

/** A number box that commits on Enter or blur and steps with arrow keys
    (Shift × 10). Invalid text reverts. */
export function NumberInput({ value, onChange, min, max, step, unit, integer, id, width = 72, ...aria }: NumberInputProps) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const st = step ?? (integer ? 1 : 0.1);
  const clamp = (v: number) => {
    let out = v;
    if (min != null) out = Math.max(min, out);
    if (max != null) out = Math.min(max, out);
    return integer ? Math.round(out) : round(out, st);
  };
  const commit = () => {
    const v = Number(text);
    if (text.trim() === "" || !Number.isFinite(v)) return setText(String(value));
    const c = clamp(v);
    setText(String(c));
    if (c !== value) onChange(c);
  };
  return (
    <span className={s.number} style={{ width }}>
      <input
        id={id}
        inputMode="decimal"
        value={text}
        aria-label={aria["aria-label"]}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const d = (e.key === "ArrowUp" ? 1 : -1) * st * (e.shiftKey ? 10 : 1);
            onChange(clamp(value + d));
          }
        }}
      />
      {unit && <span className={s.unit}>{unit}</span>}
    </span>
  );
}

interface SliderProps extends Omit<NumberInputProps, "width"> {
  label: string;
  min: number;
  max: number;
  /** Shown under the track's ends, e.g. "fainter" and "brighter". */
  ends?: [string, string];
}

/** A slider paired with its exact value: drag for feel, type for precision. */
export function Slider({ label, value, onChange, min, max, step, unit, integer, ends, id }: SliderProps) {
  const auto = useId();
  const inputId = id ?? auto;
  const st = step ?? (integer ? 1 : (max - min) / 100);
  const pct = ((Math.min(Math.max(value, min), max) - min) / (max - min || 1)) * 100;
  return (
    <div className={s.slider}>
      <div className={s.sliderRow}>
        <input
          type="range"
          className={s.range}
          min={min}
          max={max}
          step={st}
          value={value}
          aria-label={label}
          style={{ "--pct": `${pct}%` } as React.CSSProperties}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <NumberInput id={inputId} value={value} onChange={onChange} min={min} max={max} step={st} unit={unit} integer={integer} aria-label={`${label} value`} />
      </div>
      {ends && (
        <div className={s.ends} aria-hidden="true">
          <span>{ends[0]}</span>
          <span>{ends[1]}</span>
        </div>
      )}
    </div>
  );
}

/** A native select, styled: familiar and accessible on every platform. */
export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={clsx(s.select, className)}>
      <select {...rest}>{children}</select>
      <ChevronDown size={14} strokeWidth={1.75} className={s.chev} aria-hidden="true" />
    </span>
  );
}

/** An on/off setting. */
export function Switch({ checked, onChange, label, id, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; id?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={clsx(s.switch, checked && s.on)}
      onClick={() => onChange(!checked)}
    >
      <span className={s.knob} />
    </button>
  );
}

/** A small exclusive choice shown all at once (2–4 options). */
export function Segmented<T extends string>({ value, onChange, options, label, size = "md" }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; title?: string }[]; label: string; size?: "sm" | "md" }) {
  return (
    <div className={clsx(s.segmented, s[`seg_${size}`])} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          title={o.title}
          className={clsx(s.segment, o.value === value && s.segOn)}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A text box. */
export function TextInput({ value, onChange, placeholder, id, ...aria }: { value: string; onChange: (v: string) => void; placeholder?: string; id?: string; "aria-label"?: string }) {
  return <input id={id} className={s.text} value={value} placeholder={placeholder} aria-label={aria["aria-label"]} onChange={(e) => onChange(e.target.value)} />;
}
