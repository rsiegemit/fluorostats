import clsx from "clsx";
import type { ReactNode } from "react";
import { ICON, type IconSize } from "./icon";
import s from "./Feedback.module.css";

export type Tone = "neutral" | "accent" | "ok" | "warn" | "error" | "found";

/** A state in words with a small coloured mark before it (job state, a stack's state).
    Colour is never the only carrier: the words say it. */
export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={clsx(s.badge, className)}>
      {tone !== "neutral" && <span className={clsx(s.mark, s[tone])} aria-hidden="true" />}
      {children}
    </span>
  );
}

interface TagProps {
  children: ReactNode;
  /** Set: the tag applies. Unset: a ghost showing what a click would do. */
  on?: boolean;
  onClick?: () => void;
  className?: string;
  /** A clickable tag's accessible name when its words alone are ambiguous ("Extra field: dextran 2"). */
  label?: string;
  /** A clickable tag's tooltip: what pressing it means. */
  title?: string;
  /** -1 where another control reaches it by key (a tile's menu), so Tab passes it by. */
  tabIndex?: number;
}

/** The product's one tag ("Extra field" on a stack). Rare by rule: never for a role a sentence already states. */
export function Tag({ children, on = true, onClick, className, label, title, tabIndex }: TagProps) {
  const cls = clsx(s.tag, !on && s.ghost, className);
  if (!onClick) return <span className={cls}>{children}</span>;
  return (
    <button type="button" className={cls} aria-pressed={on} aria-label={label} title={title} tabIndex={tabIndex} onClick={onClick}>
      {children}
    </button>
  );
}

/** The small warning triangle that leads a problem sentence (and marks a question on a tile). */
export function WarnMark({ size = ICON.size, className }: { size?: IconSize; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 14 14" aria-hidden="true">
      <path d="M7 1.2 13.2 12.4H.8Z" fill="currentColor" />
      <path d="M7 5.2v3.4" stroke="var(--bg)" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="7" cy="10.4" r=".85" fill="var(--bg)" />
    </svg>
  );
}

/** A dot for an error; a note's place in the mark column is kept empty, so its text lines up with a warning's beside it and
    no grey bullet stands before it (design r4 R4-14). */
function DotMark({ tone }: { tone: "error" | "info" }) {
  return <span className={tone === "error" ? clsx(s.dotMark, s.error) : s.noMark} aria-hidden="true" />;
}

interface NoticeProps {
  tone?: "warn" | "error" | "info";
  /** The sentence's lead, in the body colour's stronger weight. */
  title?: string;
  /** Shown because of something the user just did, so a screen reader announces it; static page content is a note, read in place. */
  live?: boolean;
  /** A suggestion, not a problem: the sentence alone, without a mark before it. */
  plain?: boolean;
  children: ReactNode;
}

/** A problem said in place: a small mark, then what happens and what to do, in body colour. No box, no banner. */
export function Notice({ tone = "warn", title, live = false, plain = false, children }: NoticeProps) {
  return (
    <div className={clsx(s.notice, plain && s.plain)} role={tone === "error" ? "alert" : live ? "status" : "note"}>
      {plain ? null : tone === "warn" ? <WarnMark className={s.warnMark} /> : <DotMark tone={tone} />}
      <div className={s.noticeBody}>
        {/* the lead is a sentence of its own: it ends in a full stop, so it never runs into the body */}
        {title && <strong className={s.noticeTitle}>{/[.?!:…]$/.test(title) ? title : `${title}.`}</strong>} {children}
      </div>
    </div>
  );
}

/** A notice's answers: small buttons on a line of their own under its sentence, reading from the left, as
    an alert's are (never links underlined in the sentence: this is an app, not a page). */
export function NoticeActions({ children, alert = false }: { children: ReactNode; alert?: boolean }) {
  return <span className={clsx(s.noticeActions, alert && s.alertActions)}>{children}</span>;
}

/** Where content will be: one line saying what goes here, and the action that fills it. */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  const stop = /[.?!]$/.test(title) ? "" : ".";
  return (
    <div className={s.empty}>
      <p className={s.emptyLine}>
        <span className={s.emptyTitle}>{title}</span>
        {children ? stop : ""} {children}
      </p>
      {action}
    </div>
  );
}
