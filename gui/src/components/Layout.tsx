import clsx from "clsx";
import { useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import s from "./Layout.module.css";

/** A dock panel's header: title, optional actions on the right. */
export function PanelHeader({ title, actions, children }: { title: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <div className={s.header}>
      <h2 className={s.title}>{title}</h2>
      {children}
      {actions && <div className={s.actions}>{actions}</div>}
    </div>
  );
}

/** A collapsible group of settings inside a dock. */
export function Section({ title, children, defaultOpen = true, actions, count }: { title: string; children: ReactNode; defaultOpen?: boolean; actions?: ReactNode; count?: number }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={s.section}>
      <div className={s.sectionHead}>
        <button type="button" className={s.sectionToggle} aria-expanded={open} onClick={() => setOpen(!open)}>
          <ChevronRight size={14} strokeWidth={1.75} className={clsx(s.chev, open && s.open)} aria-hidden="true" />
          <span>{title}</span>
          {count != null && <span className={s.count}>{count}</span>}
        </button>
        {actions}
      </div>
      {open && <div className={s.sectionBody}>{children}</div>}
    </section>
  );
}

/** Tabs across the top of a dock or workspace. */
export function Tabs<T extends string>({ value, onChange, tabs, label }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: ReactNode }[]; label: string }) {
  return (
    <div className={s.tabs} role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={t.value === value}
          className={clsx(s.tab, t.value === value && s.tabOn)}
          onClick={() => onChange(t.value)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** A label–value row for read-only results (tabular figures, units muted). */
export function Stat({ label, value, unit, hint, emphasis }: { label: ReactNode; value: ReactNode; unit?: string; hint?: string; emphasis?: boolean }) {
  return (
    <div className={clsx(s.stat, emphasis && s.statEm)} title={hint}>
      <span className={s.statLabel}>{label}</span>
      <span className={s.statValue}>
        {value}
        {unit && <span className={s.statUnit}>{unit}</span>}
      </span>
    </div>
  );
}
