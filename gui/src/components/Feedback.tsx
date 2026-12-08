import clsx from "clsx";
import type { ReactNode } from "react";
import { AlertTriangle, CircleAlert, Info } from "lucide-react";
import s from "./Feedback.module.css";

export type Tone = "neutral" | "accent" | "ok" | "warn" | "error" | "found";

/** A small status label (job state, role, flag). */
export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={clsx(s.badge, s[tone], className)}>{children}</span>;
}

/** An inline message with a reason and, ideally, what to do about it. */
export function Notice({ tone = "warn", title, children }: { tone?: "warn" | "error" | "info"; title?: string; children: ReactNode }) {
  const Icon = tone === "error" ? CircleAlert : tone === "warn" ? AlertTriangle : Info;
  return (
    <div className={clsx(s.notice, s[`n_${tone}`])} role={tone === "error" ? "alert" : "status"}>
      <Icon size={15} strokeWidth={1.75} className={s.noticeIcon} aria-hidden="true" />
      <div>
        {title && <strong className={s.noticeTitle}>{title}</strong>}
        <div className={s.noticeBody}>{children}</div>
      </div>
    </div>
  );
}

/** What to show where content will be: says what goes here and how to get it. */
export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={s.empty}>
      {icon && <div className={s.emptyIcon}>{icon}</div>}
      <h3 className={s.emptyTitle}>{title}</h3>
      {children && <p className={s.emptyBody}>{children}</p>}
      {action && <div className={s.emptyAction}>{action}</div>}
    </div>
  );
}

/** A keyboard key, for shortcut hints. */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className={s.kbd}>{children}</kbd>;
}
