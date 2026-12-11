import { Button, Notice } from "@/components";
import type { BlankNote } from "./stackChecks";
import s from "./RunPanel.module.css";

/** "1 no fluo2", "1 no fluo2 and 2 no fluoro 100". */
const listed = (names: readonly string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** What a depth run will say of its blanks, one note per kind; the blanks a note groups open on request. Blanks that end
    above their stacks, when deeper ones were set aside, are swapped for them in one click (`onSwap`). */
export function BlankNoteList({ notes, onSwap }: { notes: readonly BlankNote[]; onSwap?: (blanks: Record<string, string[]>) => void }) {
  return notes.map((note) => (
    <Notice key={note.text} tone={note.tone}>
      {note.text}
      {note.swap && onSwap && (
        <span className={s.noteAction}>
          <Button size="sm" onClick={() => onSwap(note.swap!.blanks)}>
            {`Use ${listed(note.swap.names)} instead`}
          </Button>
          {` ${note.swap.names.length === 1 ? "It was" : "They were"} found with these conditions and reach as deep as their stacks.`}
        </span>
      )}
      {note.items.length > 0 && (
        // each blank on request: a time course's shared blanks would otherwise fill the sidebar
        <details className={s.noteMore}>
          <summary>{`${note.more ?? "Each blank"} (${note.items.length})`}</summary>
          <ul className={s.askList}>
            {note.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </details>
      )}
    </Notice>
  ));
}
