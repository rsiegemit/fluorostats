import clsx from "clsx";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChartColumn, File, FileJson, Folder, Image, Layers } from "lucide-react";
import type { Entry, EntryKind } from "@/api/types";
import { Badge } from "@/components";
import { useFormats } from "@/api/hooks";
import { fmtBytes } from "@/lib/format";
import { DRAG_TYPE, isStack, readerHint } from "./libraryModel";
import s from "./FileList.module.css";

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

export function KindIcon({ kind, size = 15 }: { kind: EntryKind; size?: number }) {
  const Icon = ICONS[kind];
  return <Icon size={size} strokeWidth={1.75} aria-hidden="true" className={clsx(s.icon, s[`k_${kind}`])} />;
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
  /** A printable key typed in the list (type-to-filter). */
  onType?: (char: string) => void;
  /** Buttons or marks at the row's end. */
  actions?: (e: Entry) => ReactNode;
  /** Single click enters folders too (pickers), instead of a double-click. */
  singleClickFolders?: boolean;
  /** Stack rows can be dragged onto an experiment. */
  draggable?: boolean;
  dense?: boolean;
  /** Take keyboard focus when shown (after keyboard navigation into a folder). */
  autoFocus?: boolean;
}

interface ListKeys {
  entries: Entry[];
  at: number;
  setCursor: (i: number) => void;
  onOpen: (e: Entry) => void;
  onBack?: () => void;
  onType?: (char: string) => void;
}

/** The list's keys: ↑/↓/Home/End move the cursor, Enter opens, Backspace goes up, a printable key types. */
function listKeyHandler({ entries, at, setCursor, onOpen, onBack, onType }: ListKeys) {
  return (ev: KeyboardEvent<HTMLDivElement>) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const e = entries[at];
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      setCursor(Math.max(0, Math.min(entries.length - 1, at + (ev.key === "ArrowDown" ? 1 : -1))));
    } else if (ev.key === "Home" || ev.key === "End") {
      ev.preventDefault();
      setCursor(ev.key === "Home" ? 0 : entries.length - 1);
    } else if (ev.key === "Enter" && e) {
      ev.preventDefault();
      onOpen(e);
    } else if (ev.key === "Backspace" && onBack) {
      ev.preventDefault();
      onBack();
    } else if (onType && ev.key.length === 1 && ev.key !== " ") {
      ev.preventDefault();
      onType(ev.key);
    }
  };
}

interface FileRowProps {
  entry: Entry;
  id: string;
  index: number;
  selected: boolean;
  isCursor: boolean;
  onOpen: (e: Entry) => void;
  onCursor: (i: number) => void;
  actions?: (e: Entry) => ReactNode;
  singleClickFolders?: boolean;
  draggable?: boolean;
}

function FileRow({ entry: e, id, index, selected, isCursor, onOpen, onCursor, actions, singleClickFolders, draggable }: FileRowProps) {
  const folderish = e.kind === "folder";
  const { data: formats } = useFormats();
  return (
    <div
      id={id}
      data-index={index}
      role="option"
      aria-selected={selected}
      className={clsx(s.row, isCursor && s.cursor, selected && s.selected)}
      title={e.reader_missing ? readerHint(e, formats) : e.path}
      draggable={draggable && isStack(e)}
      onDragStart={(ev) => {
        ev.dataTransfer.setData(DRAG_TYPE, e.path);
        ev.dataTransfer.setData("text/plain", e.path);
        ev.dataTransfer.effectAllowed = "copy";
      }}
      onMouseDown={() => onCursor(index)}
      onClick={() => {
        if (!folderish || singleClickFolders) onOpen(e);
      }}
      onDoubleClick={() => {
        if (folderish && !singleClickFolders) onOpen(e);
      }}
    >
      <KindIcon kind={e.kind} />
      <span className={s.name}>{e.name}</span>
      {e.reader_missing && (
        <Badge tone="warn" className={s.badge}>
          needs {e.reader_missing}
        </Badge>
      )}
      <span className={s.meta}>{e.size != null ? fmtBytes(e.size) : <span className="visually-hidden">{KIND_LABEL[e.kind]}</span>}</span>
      {actions && <span className={s.actions}>{actions(e)}</span>}
    </div>
  );
}

/** A keyboard-driven list of folder entries: ↑/↓ move, Enter opens, Backspace goes up. */
export function FileList({ entries, label, isSelected, onOpen, onBack, onType, actions, singleClickFolders, draggable, dense, autoFocus }: FileListProps) {
  const [cursor, setCursor] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const base = useId();
  const at = Math.min(cursor, Math.max(entries.length - 1, 0));

  useEffect(() => {
    if (autoFocus) listRef.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);

  return (
    <div
      ref={listRef}
      className={clsx(s.list, dense && s.dense)}
      role="listbox"
      aria-label={label}
      tabIndex={entries.length ? 0 : -1}
      aria-activedescendant={entries.length ? `${base}-${at}` : undefined}
      onKeyDown={listKeyHandler({ entries, at, setCursor, onOpen, onBack, onType })}
    >
      {entries.map((e, i) => (
        <FileRow
          key={e.path}
          entry={e}
          id={`${base}-${i}`}
          index={i}
          selected={isSelected?.(e) ?? false}
          isCursor={i === at}
          onOpen={onOpen}
          onCursor={setCursor}
          actions={actions}
          singleClickFolders={singleClickFolders}
          draggable={draggable}
        />
      ))}
    </div>
  );
}
