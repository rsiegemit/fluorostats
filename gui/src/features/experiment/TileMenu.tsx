import { type RefObject, useEffect, useRef } from "react";
import { Popover } from "@/components";
import p from "@/components/Popover.module.css";

export interface TileAction {
  key: string;
  label: string;
  onSelect: () => void;
}

/** A stack tile's context menu (right-click, Shift+F10 or the menu key): its actions, as a native app's item menu. Focus
    goes to the first item, and back to the tile when the menu closes. */
export function TileMenu({ anchor, label, actions, onClose }: { anchor: RefObject<HTMLElement>; label: string; actions: TileAction[]; onClose: () => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  const close = () => {
    onClose();
    anchor.current?.querySelector<HTMLElement>("[role=button]")?.focus();
  };
  return (
    <Popover anchor={anchor} onClose={close} label={label} role="menu" className={p.menu}>
      <div>
        {actions.map((a, i) => (
          <button
            key={a.key}
            ref={i === 0 ? first : undefined}
            type="button"
            role="menuitem"
            className={p.item}
            onClick={() => {
              close();
              a.onSelect();
            }}
          >
            <span>{a.label}</span>
          </button>
        ))}
      </div>
    </Popover>
  );
}

/** Whether a key opens a context menu: the menu key, or Shift+F10. */
export const opensMenu = (ev: { key: string; shiftKey: boolean }) => ev.key === "ContextMenu" || (ev.shiftKey && ev.key === "F10");
