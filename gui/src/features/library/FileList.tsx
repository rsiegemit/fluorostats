import clsx from "clsx";
import { useEffect, useId, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { ChartColumn, File, FileJson, Folder, Image, Layers } from "lucide-react";
import { ICON, type IconSize } from "@/components/icon";
import { api } from "@/api/client";
import type { Entry, EntryKind, StackHeader } from "@/api/types";
import { Badge, Popover } from "@/components";
import { useFormats } from "@/api/hooks";
import { fmtBytes } from "@/lib/format";
import { THUMB_SIZE, requestThumb, useThumbs } from "@/lib/thumbs";
import { useHeaders } from "@/features/experiment/headers";
import { DRAG_TYPE, nameEnds, readerHint, stackFacts } from "./libraryModel";
import s from "./FileList.module.css";
import { isStack } from "@/lib/stacks";

const ICONS: Record<EntryKind, typeof Folder> = {
  folder: Folder,
  volume: Layers,
  image: Image,
  run: ChartColumn,
  manifest: FileJson,
  other: File,
};

const KIND_LABEL: Record<EntryKind, string> = {
  folder: "Folder",
  volume: "Z-stack",
  image: "Image",
  run: "Results",
  manifest: "Experiment",
  other: "File",
};

/** How long typed letters keep adding to one type-ahead search in a list. */
const TYPEAHEAD_MS = 500;

export function KindIcon({ kind, size = ICON.size }: { kind: EntryKind; size?: IconSize }) {
  const Icon = ICONS[kind];
  return <Icon {...ICON} size={size} aria-hidden="true" className={clsx(s.icon, s[`k_${kind}`])} />;
}

/**
 * A row's mark: a stack or picture shows its own channels (the thumbnail the rail and Home
 * already made), never one glyph repeated down the list; with none yet, its kind's glyph.
 * Folders, runs and files keep their kind's glyph.
 */
function RowMark({ entry, thumb }: { entry: Entry; thumb: string | undefined }) {
  // every mark in one box, so every name starts on one edge; a picture not made yet shows its kind meanwhile (r13 aes X16)
  if (!isStack(entry) || !thumb)
    return (
      <span className={s.mark}>
        <KindIcon kind={entry.kind} />
      </span>
    );
  return (
    <span className={s.thumb}>
      <img src={thumb} alt="" draggable={false} />
    </span>
  );
}

/** Asks for a stack row's picture once the row scrolls into view (at once where that cannot be watched): every row
    shown gets its own, not only those another view drew. */
function useThumbWhenSeen(row: RefObject<HTMLElement>, entry: Entry, has: boolean) {
  useEffect(() => {
    if (has || !isStack(entry) || entry.reader_missing) return;
    const ask = () => requestThumb(entry.path, api.pictureUrl(entry.path, 2 * THUMB_SIZE));
    if (typeof IntersectionObserver === "undefined" || !row.current) return ask();
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && (ask(), io.disconnect()));
    io.observe(row.current);
    return () => io.disconnect();
  }, [row, entry, has]);
}

/** A name cut in its middle when too long, its end kept whole ("final_with_lu…n_A.csv"), so like names stay apart. */
function RowName({ name }: { name: string }) {
  const [head, tail] = nameEnds(name);
  if (!tail) return <span className={s.name}>{name}</span>;
  // read whole: the two parts are laid out side by side, which a reader would hear as two words
  return (
    <span className={s.name}>
      <span className="visually-hidden">{name}</span>
      <span className={s.nameHead} aria-hidden="true">
        {head}
      </span>
      <span className={s.nameTail} aria-hidden="true">
        {tail}
      </span>
    </span>
  );
}

/** A row's one action (a folder used as an experiment, a table's commands): a quiet icon at the
    row's end for the pointer, Shift+Enter on the row for the keyboard. */
export interface RowAction {
  label: string;
  icon: ReactNode;
  run: () => void;
}

interface FileListProps {
  entries: Entry[];
  label: string;
  /** The entry shown as chosen (the open stack, a ticked file). */
  isSelected?: (e: Entry) => boolean;
  /** Enter, or a double-click on a folder / a click on anything else. */
  onOpen: (e: Entry) => void;
  /** Backspace: go up a folder. */
  onBack?: () => void;
  /** A printable key typed in the list (type-to-filter); without it, letters jump to a matching name. */
  onType?: (char: string) => void;
  /** The row's action, if it has one. */
  action?: (e: Entry) => RowAction | null;
  /** A mark at the row's end that does nothing (a tick on a chosen file). */
  mark?: (e: Entry) => ReactNode;
  /** Single click enters folders too (pickers), instead of a double-click. */
  singleClickFolders?: boolean;
  /** Stack rows can be dragged onto an experiment. */
  draggable?: boolean;
  dense?: boolean;
  /** Take keyboard focus when shown (after keyboard navigation into a folder). */
  autoFocus?: boolean;
  /** The entry the person moved the cursor to (a click, the arrow keys): a picker's choice before it is opened. */
  onPoint?: (e: Entry) => void;
}

interface ListKeys {
  entries: Entry[];
  at: number;
  setCursor: (i: number) => void;
  onOpen: (e: Entry) => void;
  onBack?: () => void;
  onType: (char: string) => void;
  action?: (e: Entry) => RowAction | null;
}

/** The list's keys: ↑/↓/Home/End move the cursor, Enter opens, Shift+Enter runs the row's action,
    Backspace goes up, a printable key types. */
function listKeyHandler({ entries, at, setCursor, onOpen, onBack, onType, action }: ListKeys) {
  return (ev: KeyboardEvent<HTMLDivElement>) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const e = entries[at];
    const move = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: entries.length - 1 }[ev.key];
    if (move !== undefined) {
      ev.preventDefault();
      setCursor(Math.max(0, Math.min(entries.length - 1, move)));
    } else if (ev.key === "Enter" && e) {
      ev.preventDefault();
      const act = ev.shiftKey ? action?.(e) : null;
      if (act) act.run();
      else onOpen(e);
    } else if (ev.key === "Backspace" && onBack) {
      ev.preventDefault();
      onBack();
    } else if (ev.key.length === 1 && ev.key !== " ") {
      ev.preventDefault();
      onType(ev.key);
    }
  };
}

/** Letters typed in quick succession move the cursor to the next name that starts with them. */
function useTypeahead(entries: Entry[], at: number, setCursor: (i: number) => void) {
  const typed = useRef({ text: "", at: 0 });
  return (char: string) => {
    const now = Date.now();
    const text = now - typed.current.at < TYPEAHEAD_MS ? typed.current.text + char.toLowerCase() : char.toLowerCase();
    typed.current = { text, at: now };
    const from = text.length > 1 ? at : at + 1;
    const order = [...entries.keys()].map((k) => (from + k) % entries.length);
    const hit = order.find((i) => entries[i]!.name.toLowerCase().startsWith(text));
    if (hit !== undefined) setCursor(hit);
  };
}

/** The picture a dragged stack carries: its icon and name, not a snapshot of the row. */
function dragImage(ev: DragEvent<HTMLElement>, e: Entry) {
  const ghost = document.createElement("div");
  ghost.className = s.dragImage!;
  ghost.textContent = e.name;
  document.body.append(ghost);
  ev.dataTransfer.setDragImage(ghost, 0, 0);
  window.setTimeout(() => ghost.remove());
}

interface FileRowProps {
  entry: Entry;
  id: string;
  /** The list's one keyboard hint, which describes the current row. */
  keysHintId: string;
  index: number;
  selected: boolean;
  isCursor: boolean;
  onOpen: (e: Entry) => void;
  onCursor: (i: number) => void;
  action: RowAction | null;
  mark?: ReactNode;
  singleClickFolders?: boolean;
  draggable?: boolean;
  /** A stack's header, once read: its channels and planes. */
  header?: StackHeader;
}

function FileRow({ entry: e, id, keysHintId, index, selected, isCursor, onOpen, onCursor, action, mark, singleClickFolders, draggable, header }: FileRowProps) {
  const folderish = e.kind === "folder";
  const rowRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState(false);
  const { data: formats } = useFormats();
  const thumbs = useThumbs();
  useThumbWhenSeen(rowRef, e, !!thumbs[e.path]);
  // a stack says its channels, planes and date; its size goes to the row's tooltip
  const facts = isStack(e) && !e.reader_missing ? stackFacts(header?.imaging ?? null, e.modified) : null;
  const hint = e.reader_missing ? readerHint(e, formats) : facts && e.size != null ? `${e.path}\n${fmtBytes(e.size)}` : e.path;
  return (
    <div
      ref={rowRef}
      id={id}
      data-index={index}
      role="option"
      aria-selected={selected}
      aria-describedby={action && isCursor ? keysHintId : undefined}
      className={clsx(s.row, isCursor && s.cursor, selected && s.selected)}
      title={hint}
      draggable={draggable && isStack(e)}
      onDragStart={(ev) => {
        ev.dataTransfer.setData(DRAG_TYPE, e.path);
        ev.dataTransfer.setData("text/plain", e.path);
        ev.dataTransfer.effectAllowed = "copy";
        dragImage(ev, e);
      }}
      onMouseDown={() => onCursor(index)}
      onContextMenu={(ev) => {
        // the row's actions in a menu at the row, as a Finder row's are: never an icon repeated down the list
        ev.preventDefault();
        onCursor(index);
        setMenu(true);
      }}
      onClick={() => {
        if (!folderish || singleClickFolders) onOpen(e);
      }}
      onDoubleClick={() => {
        if (folderish && !singleClickFolders) onOpen(e);
      }}
    >
      <RowMark entry={e} thumb={thumbs[e.path]} />
      <RowName name={e.name} />
      {e.reader_missing && (
        <Badge tone="warn" className={s.badge}>
          needs {e.reader_missing}
        </Badge>
      )}
      <span className={s.meta}>{facts || (e.size != null ? fmtBytes(e.size) : <span className="visually-hidden">{KIND_LABEL[e.kind]}</span>)}</span>
      {mark}
      {action && <ActionIcon action={action} away={!isCursor} />}
      {menu && <RowMenu anchor={rowRef} entry={e} action={action} onOpen={onOpen} onClose={() => setMenu(false)} />}
    </div>
  );
}

/** A row's action for the pointer: an icon on the current row (the keyboard's way is Shift+Enter, which the list's
    one hint says of the current row). */
function ActionIcon({ action, away }: { action: RowAction; away: boolean }) {
  return (
    <>
      <span
        className={clsx(s.action, away && s.actionAway)}
        aria-hidden="true"
        title={action.label}
        onClick={(ev) => {
          ev.stopPropagation();
          action.run();
        }}
        onDoubleClick={(ev) => ev.stopPropagation()}
      >
        {action.icon}
      </span>
    </>
  );
}

interface RowMenuProps {
  anchor: RefObject<HTMLDivElement>;
  entry: Entry;
  action: RowAction | null;
  onOpen: (e: Entry) => void;
  onClose: () => void;
}

/** A row's right-click menu, as a Finder row's: Open, then the row's action. Its keys and clicks stay in it (the list behind would take them). */
function RowMenu({ anchor, entry, action, onOpen, onClose }: RowMenuProps) {
  const items = [{ key: "open", label: isStack(entry) ? "Open in Explore" : "Open", run: () => onOpen(entry) }, ...(action ? [{ key: "action", label: action.label, run: action.run }] : [])];
  return (
    <Popover anchor={anchor} onClose={onClose} label={entry.name} role="menu" className={s.menu}>
      <div onKeyDown={(ev) => ev.stopPropagation()} onClick={(ev) => ev.stopPropagation()} onDoubleClick={(ev) => ev.stopPropagation()} onMouseDown={(ev) => ev.stopPropagation()}>
        {items.map((i) => (
          <button
            key={i.key}
            type="button"
            role="menuitem"
            className={s.menuItem}
            onClick={() => {
              onClose();
              i.run();
            }}
          >
            {i.label}
          </button>
        ))}
      </div>
    </Popover>
  );
}

/** A keyboard-driven list of folder entries: ↑/↓ move, Enter opens, Backspace goes up. */
export function FileList({ entries, label, isSelected, onOpen, onBack, onType, action, mark, singleClickFolders, draggable, dense, autoFocus, onPoint }: FileListProps) {
  const [cursor, moveCursor] = useState(0);
  const setCursor = (i: number) => {
    moveCursor(i);
    if (entries[i]) onPoint?.(entries[i]!);
  };
  const listRef = useRef<HTMLDivElement>(null);
  const base = useId();
  const at = Math.min(cursor, Math.max(entries.length - 1, 0));
  const typeahead = useTypeahead(entries, at, setCursor);

  useEffect(() => {
    if (autoFocus) listRef.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const current = entries[at] ? (action?.(entries[at]!) ?? null) : null;
  const headers = useHeaders(entries.filter((e) => isStack(e) && !e.reader_missing).map((e) => e.path));
  return (
    <>
      <div
        ref={listRef}
        className={clsx(s.list, dense && s.dense)}
        role="listbox"
        aria-label={label}
        tabIndex={entries.length ? 0 : -1}
        aria-activedescendant={entries.length ? `${base}-${at}` : undefined}
        onKeyDown={listKeyHandler({ entries, at, setCursor, onOpen, onBack, onType: onType ?? typeahead, action })}
      >
        {entries.map((e, i) => (
          <FileRow
            key={e.path}
            entry={e}
            id={`${base}-${i}`}
            keysHintId={`${base}-keys`}
            index={i}
            selected={isSelected?.(e) ?? false}
            isCursor={i === at}
            onOpen={onOpen}
            onCursor={setCursor}
            action={action?.(e) ?? null}
            mark={mark?.(e)}
            singleClickFolders={singleClickFolders}
            draggable={draggable}
            header={headers.get(e.path)}
          />
        ))}
      </div>
      <KeysHint id={`${base}-keys`} action={current} />
    </>
  );
}

/** The current row's keyboard action, said once under the list (shown while the list has the keyboard). */
function KeysHint({ id, action }: { id: string; action: RowAction | null }) {
  if (!action) return null;
  return (
    <p id={id} className={s.keysHint}>
      Shift+Enter: {action.label}
    </p>
  );
}
