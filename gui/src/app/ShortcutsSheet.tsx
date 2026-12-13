import { useCallback, useEffect, useState } from "react";
import { CircleHelp } from "lucide-react";
import { Dialog, Keys, Switch, Tooltip, useOneSheet } from "@/components";
import { ICON_LG } from "@/components/icon";
import { host } from "@/lib/host";
import { menuShortcuts } from "@/lib/host/appMenu";
import { SHORTCUTS, SHORTCUT_GROUPS, setSingleKeys, singleKeysOn, type Shortcut } from "@/lib/shortcuts";
import s from "./ShortcutsSheet.module.css";
import { SINGLE_KEYS } from "@/lib/copy";

const typing = (el: Element | null) =>
  !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el as HTMLElement).isContentEditable);

/** "?" opens the sheet from anywhere but a text field. */
export function useShortcutsKey(open: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || !singleKeysOn() || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || typing(document.activeElement)) return;
      e.preventDefault();
      open();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}

/** Keys as one comparable text, "?" and Shift with "/" being the same keys. */
const keysOf = (keys: readonly string[]) => keys.join("+").replace("Shift+/", "?");

/** The keys the sheet's own groups already list: a menu command with the same keys (Settings, Help) is not listed twice. */
const LISTED = new Set(
  SHORTCUT_GROUPS.flatMap((g) => g.items.map((id): Shortcut => SHORTCUTS[id]))
    .flatMap((sc) => [sc.keys, ...(sc.menu ? [sc.menu] : [])])
    .map(keysOf),
);

/** ⌘? in the Mac app: macOS keeps it for the Help menu's search (FluoroStats Help listed there), so the window never
    sees it (r13 desktop X4); the browser and other systems open Help on it. */
const MAC_APP_HELP: Shortcut = { ...SHORTCUTS.help, label: "Search the Help menu" };

/** One shortcut: what it does, then its keys (and the other key that does the same). */
function Row({ shortcut }: { shortcut: Shortcut }) {
  return (
    <li className={s.row}>
      <span className={s.label}>{shortcut.label}</span>
      <span className={s.keys}>
        {host.desktop && shortcut.menu && (
          <>
            <Keys keys={shortcut.menu} />
            <span className={s.then}>or</span>
          </>
        )}
        {shortcut.sequence ? (
          shortcut.keys.map((k, i) => (
            <span key={k} className={s.keys}>
              {i > 0 && <span className={s.then}>then</span>}
              <Keys keys={[k]} />
            </span>
          ))
        ) : (
          <Keys keys={shortcut.keys} />
        )}
        {shortcut.alt && (
          <>
            <span className={s.then}>or</span>
            <Keys keys={shortcut.alt} />
          </>
        )}
      </span>
    </li>
  );
}

/** The keyboard shortcuts, listed from the one registry tooltips also read. */
export function ShortcutsSheet({ onClose }: { onClose: () => void }) {
  const [single, setSingle] = useState(singleKeysOn);
  const footer = (
    <span className={s.single}>
      <Switch
        checked={single}
        showLabel
        label={SINGLE_KEYS}
        onChange={(on) => {
          setSingleKeys(on);
          setSingle(on);
        }}
      />
      <span className={s.singleHint}>Letters and digits act only in the viewer and the stack rail.</span>
    </span>
  );
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose} wide="three" scrollLabel="Shortcuts" footer={footer}>
      <div className={s.groups}>
        {SHORTCUT_GROUPS.map((g, i) => (
          <section key={g.title} aria-labelledby={`keys-group-${i}`}>
            <h3 id={`keys-group-${i}`} className={s.group}>
              {g.title}
            </h3>
            <ul className={s.list}>
              {g.items.map((id) => (
                <Row key={id} shortcut={id === "help" && host.desktop && host.platform === "mac" ? MAC_APP_HELP : SHORTCUTS[id]} />
              ))}
            </ul>
          </section>
        ))}
        {/* the desktop app's menu bar, read from the entries it is built from */}
        {host.desktop && (
          <section aria-labelledby="keys-group-menu">
            <h3 id="keys-group-menu" className={s.group}>
              Menu bar
            </h3>
            <ul className={s.list}>
              {menuShortcuts(host.platform === "mac").filter((m) => !LISTED.has(keysOf(m.keys))).map((m) => (
                <Row key={m.label} shortcut={m} />
              ))}
            </ul>
          </section>
        )}
      </div>
    </Dialog>
  );
}

/** The top bar's "?" and the sheet it opens; `className` places the "?" (the sheet opens whether or not it shows). */
export function ShortcutsButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  const hide = useCallback(() => setOpen(false), []);
  useOneSheet(open, hide);
  useShortcutsKey(show);
  return (
    <>
      <Tooltip content="Keyboard shortcuts" shortcut="shortcuts" className={className}>
        <button type="button" className={s.help} aria-label="Keyboard shortcuts" aria-keyshortcuts="?" onClick={show}>
          <CircleHelp {...ICON_LG} aria-hidden="true" />
        </button>
      </Tooltip>
      {open && <ShortcutsSheet onClose={hide} />}
    </>
  );
}
