import { Notice } from "@/components";
import type { BlankNote } from "./stackChecks";
import s from "./RunPanel.module.css";

/** What a depth run will say of its blanks, one note per kind; the blanks a note groups open on request. */
export function BlankNoteList({ notes }: { notes: readonly BlankNote[] }) {
  return notes.map((note) => (
    <Notice key={note.text} tone={note.tone}>
      {note.text}
      {note.items.length > 0 && (
        // each blank on request: a time course's shared blanks would otherwise fill the sidebar
        <details className={s.noteMore}>
          <summary>{`Each blank (${note.items.length})`}</summary>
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
