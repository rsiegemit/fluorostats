import { useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import { Check, ChevronDown } from "lucide-react";
import { ICON, ICON_STRONG } from "./icon";
import { capOf, isMac, SHORTCUTS, type ShortcutId } from "@/lib/shortcuts";
import { IconButton } from "./Button";
import { usePopoverDismissal, usePopoverPosition } from "./usePopover";
import { rememberTrigger } from "./useReturnFocus";
import s from "./Popover.module.css";

interface PopoverProps {
  /** The element it hangs from; Escape returns focus there. */
  anchor: RefObject<HTMLElement>;
  onClose: () => void;
  /** Its accessible name. */
  label: string;
  role?: "dialog" | "menu";
  children: ReactNode;
  className?: string;
}

/** The landmarks (and dialogs) a menu stays inside, so its items are never content outside every landmark. */
const MENU_HOME = "main, aside, nav, header, footer, section[aria-label], section[aria-labelledby], [role='region'], [role='complementary'], dialog, [role='dialog']";

/** A floating panel under its anchor (right edges aligned; above it, or shifted, to stay in the window): takes focus, closes on Escape or a press outside.
    A menu is placed in its trigger's landmark (it is drawn fixed, so no scroller clips it); a dialog is a region of its own. */
export function Popover({ anchor, onClose, label, role = "dialog", children, className }: PopoverProps) {
  const panel = useRef<HTMLDivElement>(null);
  const pos = usePopoverPosition(anchor, panel);
  usePopoverDismissal(panel, anchor, onClose);
  const home = (role === "menu" && anchor.current?.closest<HTMLElement>(MENU_HOME)) || document.body;
  return createPortal(
    <div
      ref={panel}
      role={role}
      aria-label={label}
      tabIndex={-1}
      className={clsx(s.popover, className)}
      style={pos ? { top: pos.top, right: pos.right } : { visibility: "hidden" }}
    >
      {children}
    </div>,
    home,
  );
}

export interface MenuItem<T extends string> {
  value: T;
  label: string;
  /** Shown but not choosable (its label says why). */
  disabled?: boolean;
}

interface MenuProps<T extends string> {
  /** The trigger's accessible name, e.g. "Analysis". */
  label: string;
  value: T;
  items: MenuItem<T>[];
  onChange: (v: T) => void;
  /** The trigger's words; the current item's label by default. */
  children?: ReactNode;
  /** The current choice as the closed trigger shows it, cut to stay apart from the others (a long condition
      name); its accessible name and tooltip keep the whole label. */
  shown?: string;
  className?: string;
}

/** A quiet pop-up menu: the trigger shows the choice with a chevron, the menu marks the current item with a brass check. */
export function Menu<T extends string>({ label, value, items, onChange, children, shown, className }: MenuProps<T>) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const current = items.find((i) => i.value === value);
  return (
    <>
      <button ref={trigger} type="button" className={clsx(s.trigger, className)} aria-haspopup="menu" aria-expanded={open} aria-label={`${label}: ${current?.label ?? ""}${typeof children === "string" ? `, ${children}` : ""}`} title={shown && shown !== current?.label ? current?.label : undefined} onClick={() => setOpen(!open)}>
        <span>{children ?? shown ?? current?.label}</span>
        <ChevronDown {...ICON} aria-hidden="true" />
      </button>
      {open && (
        <Popover anchor={trigger} onClose={() => setOpen(false)} label={label} role="menu" className={s.menu}>
          <div>
            {items.map((i) => (
              <button
                key={i.value}
                type="button"
                role="menuitemradio"
                aria-checked={i.value === value}
                disabled={i.disabled}
                className={s.item}
                onClick={() => {
                  onChange(i.value);
                  setOpen(false);
                  trigger.current?.focus();
                }}
              >
                <span className={s.check}>{i.value === value && <Check {...ICON_STRONG} aria-hidden="true" />}</span>
                <span>{i.label}</span>
              </button>
            ))}
          </div>
        </Popover>
      )}
    </>
  );
}

export interface ActionItem {
  key: string;
  label: string;
  onSelect: () => void;
  /** A setting that is on or off, shown with a check. */
  checked?: boolean;
  disabled?: boolean;
  /** A hairline above it, starting a group. */
  group?: boolean;
  /** Its keyboard shortcut, written at the right as native menus do. */
  shortcut?: ShortcutId;
}

/** "Z", "⌘E": a shortcut as plain menu text. */
const shortcutText = (id: ShortcutId) => SHORTCUTS[id].keys.map((k) => capOf(k, isMac())).join("");

interface ActionMenuProps {
  label: string;
  items: ActionItem[];
  /** An icon-only trigger (the label is its name and tooltip)… */
  icon?: ReactNode;
  /** …or a quiet word with a chevron, like a menu-bar title. */
  text?: string;
}

/** A quiet button opening a menu of actions (the less frequent ones behind a toolbar). */
export function ActionMenu({ label, icon, text, items }: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const close = () => setOpen(false);
  return (
    <span ref={anchor} className={s.actionAnchor}>
      {text ? (
        <button type="button" className={s.trigger} aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}>
          <span>{text}</span>
          <ChevronDown {...ICON} aria-hidden="true" />
        </button>
      ) : (
        <IconButton size="sm" label={label} icon={icon} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} />
      )}
      {open && (
        <Popover anchor={anchor} onClose={close} label={label} role="menu" className={s.menu}>
          <div>
            {items.map((i) => (
              <button
                key={i.key}
                type="button"
                role={i.checked === undefined ? "menuitem" : "menuitemcheckbox"}
                aria-checked={i.checked}
                disabled={i.disabled}
                className={clsx(s.item, i.group && s.group)}
                onClick={() => {
                  close();
                  // back on the trigger first, so a dialog the item opens returns focus there
                  const trigger = anchor.current?.querySelector("button") ?? null;
                  rememberTrigger(trigger);
                  trigger?.focus();
                  i.onSelect();
                }}
              >
                <span className={s.check}>{i.checked && <Check {...ICON_STRONG} aria-hidden="true" />}</span>
                <span>{i.label}</span>
                {i.shortcut && (
                  <span className={s.shortcut} aria-hidden="true">
                    {shortcutText(i.shortcut)}
                  </span>
                )}
              </button>
            ))}
          </div>
        </Popover>
      )}
    </span>
  );
}
