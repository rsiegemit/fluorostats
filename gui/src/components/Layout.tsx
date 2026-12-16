import clsx from "clsx";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { ICON } from "./icon";
import s from "./Layout.module.css";

/** A dock's header: its title (15 / 600), actions on the right. */
export function PanelHeader({ title, actions, children }: { title: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <div className={s.header}>
      <h2 className={s.title}>{title}</h2>
      {children}
      {actions && <div className={s.actions}>{actions}</div>}
    </div>
  );
}

interface DisclosureProps {
  /** The words on the toggle; they say what opens ("Profile values (51 slices)"). */
  summary: ReactNode;
  /** The words while it is open, when they differ ("Hide log" for "Show log"). */
  openSummary?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}

/** Something folded away until asked for: a chevron and its words, the content under them. */
export function Disclosure({ summary, openSummary, children, defaultOpen = false, className }: DisclosureProps) {
  const [open, setOpen] = useState(defaultOpen);
  const body = useId();
  return (
    <div className={clsx(s.disclosure, className)}>
      <button type="button" className={s.disclosureToggle} aria-expanded={open} aria-controls={body} onClick={() => setOpen(!open)}>
        <ChevronRight {...ICON} className={clsx(s.chev, open && s.open)} aria-hidden="true" />
        <span>{open && openSummary !== undefined ? openSummary : summary}</span>
      </button>
      {open && (
        <div id={body} className={s.disclosureBody}>
          {children}
        </div>
      )}
    </div>
  );
}

interface SectionProps {
  title: string;
  /** Its toggle's accessible name, holding the title, where the title alone would repeat another control's name. */
  name?: string;
  /** Its heading level in the page's outline (3 by default: under a dock's h2). */
  level?: 2 | 3 | 4;
  children: ReactNode;
  defaultOpen?: boolean;
  actions?: ReactNode;
  count?: number;
}

/** A titled, foldable group of settings inside a dock, on a hairline. */
export function Section({ title, name, children, defaultOpen = true, actions, count, level = 3 }: SectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  const Heading = `h${level}` as const;
  return (
    <section className={s.section}>
      <div className={s.sectionHead}>
        <Heading className={s.sectionHeading}>
          <button type="button" className={s.sectionToggle} aria-expanded={open} aria-label={name} onClick={() => setOpen(!open)}>
            <span>{title}</span>
            {count != null && <span className={s.count}>{count}</span>}
            <ChevronRight {...ICON} className={clsx(s.chev, s.sectionChev, open && s.open)} aria-hidden="true" />
          </button>
        </Heading>
        {actions}
      </div>
      {open && <div className={s.sectionBody}>{children}</div>}
    </section>
  );
}

/** The ids that tie a tab to its panel, from the tab list's label and the tab's value. */
const tabIds = (label: string, value: string) => {
  const base = `tabs-${label}-${value}`.replace(/[^\w-]+/g, "-").toLowerCase();
  return { tab: `${base}-tab`, panel: `${base}-panel` };
};

/** What the panel under `Tabs` spreads on itself: its role, id and the tab that names it. */
export const tabPanelProps = (label: string, value: string) => ({ role: "tabpanel", id: tabIds(label, value).panel, "aria-labelledby": tabIds(label, value).tab });

/** The element that scrolls `el`: itself or its nearest ancestor that does. */
function scrollerOf(el: HTMLElement | null): HTMLElement | null {
  for (let n = el; n; n = n.parentElement) {
    const { overflowY } = getComputedStyle(n);
    if ((overflowY === "auto" || overflowY === "scroll") && n.scrollHeight > n.clientHeight) return n;
  }
  return null;
}

/** A newly chosen tab's panel opens at its top, not at the scroll the last tab's panel left. */
function useTopOnTabChange(label: string, value: string) {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const scroller = scrollerOf(document.getElementById(tabIds(label, value).panel));
    if (scroller) scroller.scrollTop = 0;
  }, [label, value]);
}

/** Tabs across the top of a dock or workspace: one tab stop (the chosen tab); ← → Home End move and choose. */
export function Tabs<T extends string>({ value, onChange, tabs, label }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: ReactNode }[]; label: string }) {
  useTopOnTabChange(label, value);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = tabs.findIndex((t) => t.value === value);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length]!.value;
    onChange(next);
    const tab = document.getElementById(tabIds(label, next).tab);
    tab?.focus();
    // a narrow window scrolls the strip: the focused tab is brought into view, never left off-screen (WCAG 2.4.7)
    tab?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  };
  return (
    <div className={s.tabs} role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map((t) => (
        <button
          key={t.value}
          id={tabIds(label, t.value).tab}
          type="button"
          role="tab"
          aria-selected={t.value === value}
          aria-controls={tabIds(label, t.value).panel}
          tabIndex={t.value === value ? 0 : -1}
          className={clsx(s.tab, t.value === value && s.tabOn)}
          onClick={() => onChange(t.value)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** A label–value row for read-only results: label left, value right in tabular figures, unit secondary. */
export function Stat({ label, value, unit, hint, emphasis, note }: { label: ReactNode; value: ReactNode; unit?: string; hint?: string; emphasis?: boolean; note?: string }) {
  return (
    <div className={clsx(s.stat, emphasis && s.statEm, note && s.statNoted)} title={hint}>
      <span className={s.statLabel}>{label}</span>
      <span className={s.statValue}>
        {value}
        {/* a real space, so the value reads and copies as "94.7 µm", as the board writes it */}
        {unit && (
          <>
            {" "}
            <span className={s.statUnit}>{unit}</span>
          </>
        )}
      </span>
      {/* why this value should not be trusted here, in words under it (a tooltip alone is never read) */}
      {note && <span className={s.statNote}>{note}</span>}
    </div>
  );
}
