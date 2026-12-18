import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useOneSheet } from "@/components";
import { useCommands, useRecordRecentStacks } from "./paletteCommands";
import { step, type Command } from "./paletteModel";
import { optionId, PaletteResults } from "./PaletteResults";
import { PaletteSearch } from "./PaletteSearch";
import { usePaletteShortcuts } from "./usePaletteShortcuts";
import { usePaletteResults } from "./usePaletteResults";
import s from "./CommandPalette.module.css";

/** The palette's keys: arrows move, Enter runs the highlighted command, Esc closes
    (here rather than through the dialog's cancel, which WebKit on Linux does not
    always fire). Tab keeps focus on the search field, the palette's one stop: the list
    is moved through with the arrows, and Tab never leaves for the page or the bare dialog. */
function onPaletteKey(e: ReactKeyboardEvent, on: { move: (by: 1 | -1) => void; enter: () => void; close: () => void }) {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") on.move(e.key === "ArrowDown" ? 1 : -1);
  else if (e.key === "Enter") on.enter();
  else if (e.key === "Escape") on.close();
  else if (e.key === "Tab") e.currentTarget.querySelector<HTMLElement>("[role='combobox']")?.focus();
  else return;
  e.preventDefault();
}

/** ⌘K / Ctrl+K: jump anywhere, open recent stacks and results, start a run. */
export function CommandPalette() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  const show = useCallback(() => {
    const d = dialog.current;
    if (!d || d.open) return;
    d.showModal();
    setOpen(true);
  }, []);
  const close = useCallback(() => dialog.current?.close(), []);
  usePaletteShortcuts(dialog, show, close);
  useOneSheet(open, close);
  useRecordRecentStacks();

  return (
    <dialog
      ref={dialog}
      className={s.dialog}
      aria-label="Command palette"
      // The close event is queued: ignore one that arrives after the palette reopened.
      onClose={() => {
        if (!dialog.current?.open) setOpen(false);
      }}
      onMouseDown={(e) => {
        if (e.target === dialog.current) close(); // a click on the backdrop
      }}
    >
      {/* drawn, and its commands gathered, only while it is open: they read every stack of the folder at hand, which
          for a library of datasets is hundreds of listings, never to be made on each screen the palette is not asked for */}
      {open && <PalettePanel close={close} />}
    </dialog>
  );
}

/** The open palette: the search field and the commands that match it, a fresh query each time it opens. */
function PalettePanel({ close }: { close: () => void }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const commands = useCommands();

  useEffect(() => setActive(0), [query]);
  const { groups, flat, activeIndex, current } = usePaletteResults(commands, query, active, true, listId);

  const choose = (cmd: Command) => {
    if (cmd.disabled) return;
    if (!cmd.keepOpen) close();
    cmd.run();
  };

  const onKeyDown = (e: ReactKeyboardEvent) =>
    onPaletteKey(e, {
      move: (by) => setActive((i) => step(i, by, flat.length)),
      enter: () => current && choose(current.item),
      close,
    });

  return (
    <div className={s.panel} onKeyDown={onKeyDown}>
      <PaletteSearch query={query} onQueryChange={setQuery} listId={listId} activeId={current ? optionId(listId, activeIndex) : undefined} />
      <PaletteResults groups={groups} query={query} listId={listId} activeIndex={activeIndex} onHover={setActive} onChoose={choose} />
    </div>
  );
}
