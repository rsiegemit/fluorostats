import clsx from "clsx";
import { useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode, type SelectHTMLAttributes } from "react";
import { ChevronDown } from "lucide-react";
import { ICON } from "./icon";
import type { ShortcutId } from "@/lib/shortcuts";
import { useFieldDescription } from "./Field";
import { Tooltip } from "./Tooltip";
import s from "./Form.module.css";

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  /** Text until hovered: for a value at the right of a settings row, or a toolbar. */
  quiet?: boolean;
}

/** A native select, styled as a pop-up button: familiar and accessible on every platform. Its
    choice is drawn over it, cut with an ellipsis where it does not fit (WebKit cuts a select's
    own text mid-word), and read whole in its tooltip. */
export function Select({ className, children, quiet, onChange, ...rest }: SelectProps) {
  const describedBy = useFieldDescription();
  const ref = useRef<HTMLSelectElement>(null);
  const [shown, setShown] = useState("");
  // when the value or the options change (an equal string re-renders nothing)
  useLayoutEffect(() => setShown(ref.current?.selectedOptions[0]?.text ?? ""), [rest.value, rest.defaultValue, children]);
  const change = (e: ChangeEvent<HTMLSelectElement>) => {
    setShown(e.target.selectedOptions[0]?.text ?? "");
    onChange?.(e);
  };
  return (
    <span className={clsx(s.select, quiet && s.quiet, className)} title={shown || undefined}>
      <select ref={ref} aria-describedby={describedBy} onChange={change} {...rest}>
        {children}
      </select>
      <span className={s.shown} aria-hidden="true">
        {shown}
      </span>
      <ChevronDown {...ICON} className={s.chev} aria-hidden="true" />
    </span>
  );
}

/** A quiet menu for the unit beside a value ("µm ▾"), in the value's own type: a slider's value and its unit read as one. */
export function UnitSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <Select quiet className={s.unitMenu} {...props} />;
}

interface SwitchProps {
  checked: boolean;
  onChange: (v: boolean) => void;
  /** Its accessible name; shown beside it with `showLabel` (a toolbar switch). */
  label: string;
  showLabel?: boolean;
  id?: string;
  disabled?: boolean;
}

/** An on/off setting: brass when on. */
export function Switch({ checked, onChange, label, showLabel, id, disabled }: SwitchProps) {
  const describedBy = useFieldDescription();
  const sw = (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      className={clsx(s.switch, checked && s.on)}
      onClick={() => onChange(!checked)}
    >
      <span className={s.knob} />
    </button>
  );
  if (!showLabel) return sw;
  return (
    // a click on the words reaches the switch, as a label's does
    <label className={s.switchLabelled}>
      {sw}
      <span>{label}</span>
    </label>
  );
}

interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  /** A tooltip naming what the choice shows. */
  title?: string;
  shortcut?: ShortcutId;
}

/** Arrow keys move the choice, as in any radio group. */
function arrowTo<T extends string>(e: KeyboardEvent, options: SegmentOption<T>[], value: T): T | null {
  const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
  if (!step) return null;
  const i = options.findIndex((o) => o.value === value);
  return options[(i + step + options.length) % options.length]!.value;
}

interface SegmentedProps<T extends string> {
  value: T;
  onChange: (v: T) => void;
  options: SegmentOption<T>[];
  label: string;
  size?: "sm" | "md";
}

/** A small exclusive choice shown all at once (2–4 views or kinds), always in words. */
export function Segmented<T extends string>({ value, onChange, options, label, size = "md" }: SegmentedProps<T>) {
  const group = useRef<HTMLDivElement>(null);
  const onKey = (e: KeyboardEvent) => {
    const next = arrowTo(e, options, value);
    if (next === null) return;
    e.preventDefault();
    onChange(next);
    requestAnimationFrame(() => group.current?.querySelector<HTMLElement>("[aria-checked='true']")?.focus());
  };
  return (
    <div ref={group} className={clsx(s.segmented, s[`seg_${size}`])} role="radiogroup" aria-label={label} onKeyDown={onKey}>
      {options.map((o) => {
        const on = o.value === value;
        const button = (
          <button key={o.value} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} className={clsx(s.segment, on && s.segOn)} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        );
        return o.title || o.shortcut ? (
          <Tooltip key={o.value} content={o.title ?? (typeof o.label === "string" ? o.label : "")} shortcut={o.shortcut}>
            {button}
          </Tooltip>
        ) : (
          button
        );
      })}
    </div>
  );
}

/** A text box. */
export function TextInput({ value, onChange, placeholder, id, ...aria }: { value: string; onChange: (v: string) => void; placeholder?: string; id?: string; "aria-label"?: string; "aria-invalid"?: boolean }) {
  const describedBy = useFieldDescription();
  return (
    <input
      id={id}
      className={s.text}
      value={value}
      placeholder={placeholder}
      aria-label={aria["aria-label"]}
      aria-invalid={aria["aria-invalid"] || undefined}
      aria-describedby={describedBy}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
