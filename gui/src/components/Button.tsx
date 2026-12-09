import clsx from "clsx";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { ariaKeys, type ShortcutId } from "@/lib/shortcuts";
import { ICON } from "./icon";
import { Spinner } from "./Spinner";
import { Tooltip, type Placement } from "./Tooltip";
import s from "./Button.module.css";

/**
 * primary: brass, 32 px, one per screen, only for the step that moves the work forward.
 * secondary: a raised button. quiet: text until hovered.
 */
export type ButtonVariant = "primary" | "secondary" | "quiet";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  /** md is 28 px (the default control), sm 24 px for toolbars and table rows. */
  size?: "sm" | "md";
  icon?: ReactNode;
  loading?: boolean;
}

/** The one button. Its words are a verb on the thing ("Run the experiment"). */
export function Button({ variant = "secondary", size = "md", icon, loading, children, className, disabled, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={clsx(s.button, s[variant], s[size], className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Spinner size={ICON.size} /> : icon}
      {children && <span>{children}</span>}
    </button>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Its accessible name and tooltip. */
  label: string;
  icon: ReactNode;
  active?: boolean;
  size?: "sm" | "md";
  /** Shown as key caps in the tooltip, and announced as aria-keyshortcuts. */
  shortcut?: ShortcutId;
  tooltipPlacement?: Placement;
}

/** A square icon-only button, quiet until hovered; always named, always with a tooltip. */
export function IconButton({ label, icon, active, size = "md", shortcut, tooltipPlacement, className, ...rest }: IconButtonProps) {
  return (
    <Tooltip content={label} shortcut={shortcut} placement={tooltipPlacement}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        aria-keyshortcuts={shortcut ? ariaKeys(shortcut) : undefined}
        className={clsx(s.icon, s[size], active && s.active, className)}
        {...rest}
      >
        {icon}
      </button>
    </Tooltip>
  );
}
