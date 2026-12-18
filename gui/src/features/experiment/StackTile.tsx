import { useRef, useState } from "react";
import { opensMenu, type TileAction, TileMenu } from "./TileMenu";
import clsx from "clsx";
import type { KeyboardEvent, MouseEvent } from "react";
import { Check, X } from "lucide-react";
import { ICON_SM_STRONG, ICON_STRONG } from "@/components/icon";
import { IconButton, Tag } from "@/components";
import { basename } from "@/lib/format";
import { EXTRA_FIELD_MEANING, stackName } from "./model";
import type { Modifiers } from "./selection";
import { SuggestionMark } from "./SuggestionMark";
import { Thumb } from "./Thumb";
import type { TileDrag } from "./useTileDrag";
import s from "./ConditionRow.module.css";
import { ROLE } from "@/api/types";
import type { DraftStack } from "./draft";

const MOVE_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];
const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

const modifiers = (ev: MouseEvent | KeyboardEvent): Modifiers => ({ shift: ev.shiftKey, toggle: isMac ? ev.metaKey : ev.ctrlKey });

interface ActionsOf {
  name: string;
  extra: boolean;
  usesExtras: boolean;
  /** The file can be shown in Explore (it was read). */
  openable: boolean;
  onOpen: () => void;
  onRename: () => void;
  onLeaveOut: () => void;
  onExtra: (extra: boolean) => void;
}

/** A tile's context-menu actions: what its buttons and double-click do, in one place for the keyboard and the pointer.
    The tile is one Tab stop of its condition, so its other controls (Leave out, Extra field, its label) are reached here. */
function tileActions({ name, extra, usesExtras, openable, onOpen, onRename, onLeaveOut, onExtra }: ActionsOf): TileAction[] {
  return [
    ...(openable ? [{ key: "open", label: "Open in Explore", onSelect: onOpen }] : []),
    { key: "rename", label: "Rename", onSelect: onRename },
    ...(usesExtras ? [{ key: "extra", label: extra ? "Count as a sample" : "Mark as an extra field", onSelect: () => onExtra(!extra) }] : []),
    { key: "out", label: `Leave ${name} out`, onSelect: onLeaveOut },
  ];
}

interface KeyActions {
  menu: () => void;
  move: (key: string) => void;
  rename: () => void;
  leaveOut: () => void;
  select: (mods: Modifiers) => void;
}

/** What a key does on a focused tile: the menu key opens its menu, Alt + an arrow moves the stack, F2 renames it, Delete (or
    Backspace) leaves it out, with the stacks selected with it, Space and Enter select it. The plain arrows move among the tiles (`useRovingTiles`). */
function pressOnTile(ev: KeyboardEvent<HTMLDivElement>, on: KeyActions) {
  if (opensMenu(ev)) {
    ev.preventDefault();
    on.menu();
  } else if (ev.altKey && MOVE_KEYS.includes(ev.key)) {
    ev.preventDefault();
    on.move(ev.key);
  } else if (ev.key === "F2") {
    ev.preventDefault();
    on.rename();
  } else if ((ev.key === "Delete" || ev.key === "Backspace") && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
    ev.preventDefault();
    on.leaveOut();
  } else if (ev.key === " " || ev.key === "Enter") {
    ev.preventDefault();
    on.select(modifiers(ev));
  }
}

interface StackTileProps {
  stack: DraftStack;
  /** Its caption while not edited: its name without its condition's ("(1)" under "Gel A day 1"), cut to stay
      apart from its neighbours' (distinctNames); its whole name when not given. */
  shortName?: string;
  selected: boolean;
  /** A dragged tile leaves a faint square where it was. */
  lifted: boolean;
  /** The insertion bar shows before this tile. */
  slotBefore: boolean;
  usesExtras: boolean;
  /** The tile its condition's tiles take Tab to (roving: the others are reached by the arrow keys). */
  tabStop: boolean;
  /** The tile took focus: it is now the one Tab takes. */
  onFocusPick: () => void;
  /** The file is gone: the tile says so instead of showing an empty square. */
  missing?: boolean;
  /** Why the server cannot read the file (or, `unfit`, why the analysis cannot measure it): the tile says so instead of showing a picture. */
  unreadable?: string;
  /** The file was read, and `unreadable` says why the analysis cannot measure it. */
  unfit?: boolean;
  /** The id of the note that says why the file cannot be read (its condition's), which describes the tile. */
  describedBy?: string;
  drag: TileDrag;
  onSelect: (mods: Modifiers) => void;
  /** Alt + an arrow: move the stack (left / right within its condition, up / down to the next one). */
  onMove: (key: string) => void;
  onExtra: (extra: boolean) => void;
  /** Keep a stack suggested as an extra field as a sample (drops the suggestion). */
  onKeep: () => void;
  onLabel: (label: string) => void;
  /** The file's name told apart from the other stacks of its condition (`namesApart`: the folder only where two share a
      name), so each label field has its own name (r33 R33-3); the file's own name when not given. */
  fileName?: string;
  /** Leave this stack out of the run, in one click (the sheet offers Undo). */
  onLeaveOut: () => void;
  /** Delete or Backspace: leave out the selection the tile is in, else its stack (the sheet offers Undo); `onLeaveOut` when not given. */
  onDelete?: () => void;
  /** Double-click: open the stack in Explore. */
  onOpen: () => void;
}

/** One stack: its thumbnail (click to select, drag to move), its name, and the Extra field tag: shown,
    with the charts' hollow dot, on a stack marked as one; on the others, with Leave out, only while the
    tile is pointed at, focused or selected (the bulk bar marks a selection too). */
export function StackTile({ stack, fileName, shortName, selected, lifted, slotBefore, usesExtras, tabStop, onFocusPick, missing = false, unreadable, unfit = false, describedBy, drag, onSelect, onMove, onExtra, onKeep, onLabel, onLeaveOut, onDelete = onLeaveOut, onOpen }: StackTileProps) {
  const name = stackName(stack);
  const file = basename(stack.path);
  const [menu, setMenu] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const extra = usesExtras && stack.role === ROLE.aux;
  const rename = () => {
    const field = box.current?.querySelector<HTMLInputElement>("input");
    field?.focus();
    field?.select();
  };
  const mark = missing ? "missing" : unreadable === undefined ? null : unfit ? "unmeasurable" : "unreadable";
  const title = missing ? `${file} is missing: ${stack.path}` : unreadable !== undefined ? `${file} ${unfit ? "cannot be measured" : "cannot be read"}: ${unreadable}` : `${stack.label ? `${stack.label} (${file})` : file}. Double-click to open it in Explore, or Shift+F10 for its menu.`; // a label tells the folder apart (r31 real-data G-1)
  const actions = tileActions({ name, extra, usesExtras, openable: !mark || mark === "unmeasurable", onOpen, onRename: rename, onLeaveOut, onExtra });
  return (
    <div ref={box} className={clsx(s.tile, slotBefore && s.slotBefore, selected && s.tileSelected)} data-tile="" onContextMenu={(ev) => (ev.preventDefault(), setMenu(true))}>
      {menu && <TileMenu anchor={box} label={`Actions for ${name}`} actions={actions} onClose={() => setMenu(false)} />}
      <div
        role="button"
        tabIndex={tabStop ? 0 : -1}
        data-pick=""
        aria-pressed={selected}
        aria-label={`${name}${extra ? ", extra field" : ""}${mark ? `, ${mark === "unmeasurable" ? "cannot be measured" : mark}` : ""}`}
        aria-keyshortcuts="Shift+F10 F2 Delete Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown"
        aria-describedby={mark === "unreadable" || mark === "unmeasurable" ? describedBy : undefined}
        title={title}
        className={clsx(s.pick, selected && s.selected, lifted && s.lifted)}
        onClick={(ev) => onSelect(modifiers(ev))}
        onDoubleClick={mark && mark !== "unmeasurable" ? undefined : onOpen}
        onFocus={onFocusPick}
        onKeyDown={(ev) => pressOnTile(ev, { menu: () => setMenu(true), move: onMove, rename, leaveOut: onDelete, select: onSelect })}
        {...drag.tile(stack.id)}
      >
        <Thumb key={mark ?? ""} path={stack.path} size="tile" mark={mark} />
        {selected && (
          <span className={s.check} aria-hidden="true">
            <Check {...ICON_SM_STRONG} />
          </span>
        )}
      </div>
      {usesExtras && stack.suggestion && <SuggestionMark name={name} suggestion={stack.suggestion} onMark={() => onExtra(true)} onKeep={onKeep} onLeaveOut={onLeaveOut} />}
      <IconButton size="sm" className={s.leaveOut} label={`Leave out ${name}`} icon={<X {...ICON_STRONG} />} tabIndex={-1} onClick={onLeaveOut} />
      {usesExtras && (
        <span className={clsx(s.extra, extra && s.extraOn)}>
          <Tag on={extra} onClick={() => onExtra(!extra)} label={`Extra field: ${name}`} title={EXTRA_FIELD_MEANING} tabIndex={-1}>
            <span className={s.hollow} aria-hidden="true" />
            <span className={s.extraWord}>Extra field</span>
          </Tag>
        </span>
      )}
      <TileName name={name} caption={shortName ?? name} file={fileName ?? file} onLabel={onLabel} />
    </div>
  );
}

/** A tile's label: its caption without the condition's name while not edited, whole while it is. */
function TileName({ name, caption, file, onLabel }: { name: string; caption: string; file: string; onLabel: (label: string) => void }) {
  const [editing, setEditing] = useState(false);
  const short = !editing && caption !== name;
  return (
    <span className={s.tileNameBox}>
      <input
        className={clsx(s.tileName, short && s.tileNameUnder)}
        value={name}
        title={caption === name ? undefined : name}
        aria-label={`Label for ${file}`}
        tabIndex={-1}
        spellCheck={false}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        onChange={(ev) => onLabel(ev.target.value)}
      />
      {/* the caption a screen reader never reads as the value: the field holds the whole label */}
      {short && (
        <span className={s.tileCaption} aria-hidden="true">
          {caption}
        </span>
      )}
    </span>
  );
}
