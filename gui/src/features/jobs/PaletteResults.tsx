import clsx from "clsx";
import { Kbd } from "@/components";
import type { Command } from "./paletteCommands";
import { highlight, type Group, type Match } from "./paletteModel";
import s from "./CommandPalette.module.css";

export const optionId = (listId: string, index: number) => `${listId}-opt-${index}`;

interface PaletteResultsProps {
  groups: Group<Command>[];
  query: string;
  listId: string;
  activeIndex: number;
  onHover: (index: number) => void;
  onChoose: (command: Command) => void;
}

/** The palette's listbox: matches in named groups, or a hint when nothing matches. */
export function PaletteResults({ groups, query, listId, activeIndex, onHover, onChoose }: PaletteResultsProps) {
  // Options are numbered across groups, in the order the arrow keys walk them.
  const firstIndex = (gi: number) => groups.slice(0, gi).reduce((n, g) => n + g.entries.length, 0);
  const count = firstIndex(groups.length);
  return (
    <>
      {/* the count, or why there is none, said politely as the query changes; outside the listbox, which holds options only */}
      <p className={count ? "visually-hidden" : s.none} role="status" aria-live="polite">
        {count ? `${count} ${count === 1 ? "result" : "results"}` : query ? `Nothing matches “${query}”. Try the name of a stack, a run, or a workspace such as Results.` : ""}
      </p>
      <div className={s.list} id={listId} role="listbox" aria-label="Commands" hidden={!count}>
        {groups.map((g, gi) => (
          <div key={g.name} role="group" aria-labelledby={`${listId}-g${gi}`} className={s.group}>
            <div className={s.groupName} id={`${listId}-g${gi}`}>
              {g.name}
              {/* a group cut short says so, with what to do: never a list that silently stops */}
              {g.total > g.entries.length && (
                <span className={s.groupMore}>
                  {" "}
                  · {g.entries.length} of {g.total}, type more to narrow
                </span>
              )}
            </div>
            {g.entries.map(({ item, match }, ei) => {
              const i = firstIndex(gi) + ei;
              return (
                <PaletteOption
                  key={item.id}
                  id={optionId(listId, i)}
                  item={item}
                  match={match}
                  on={i === activeIndex}
                  onHover={() => onHover(i)}
                  onChoose={() => onChoose(item)}
                />
              );
            })}
          </div>
        ))}
      </div>
    </>
  );
}

interface PaletteOptionProps {
  id: string;
  item: Command;
  match: Match;
  on: boolean;
  onHover: () => void;
  onChoose: () => void;
}

/** One command: icon, title with the matched letters marked, detail, badge and shortcut. */
function PaletteOption({ id, item, match, on, onHover, onChoose }: PaletteOptionProps) {
  return (
    <div id={id} role="option" aria-selected={on} className={clsx(s.option, on && s.optionOn)} onMouseMove={() => !on && onHover()} onClick={onChoose}>
      <span className={s.icon}>{item.icon}</span>
      <span className={s.text}>
        <span className={s.title}>
          {highlight(item.title, match.indices).map((r, k) =>
            r.hit ? (
              <mark key={k} className={s.hit}>
                {r.text}
              </mark>
            ) : (
              <span key={k}>{r.text}</span>
            ),
          )}
        </span>
        {item.detail && <span className={s.detail}>{item.detail}</span>}
      </span>
      {item.badge}
      {item.keys && (
        <span className={s.keys} aria-label={`Shortcut ${item.keys.join(" then ")}`}>
          {item.keys.map((k) => (
            <Kbd key={k}>{k}</Kbd>
          ))}
        </span>
      )}
    </div>
  );
}
