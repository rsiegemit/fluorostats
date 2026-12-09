import { useId, type ReactNode } from "react";
import s from "./RecentList.module.css";

export interface RecentItem {
  key: string;
  /** What it is, in the user's own words (a file or folder name). */
  name: string;
  /** Where it is or what is in it, secondary. */
  detail?: ReactNode;
  /** The full path, as the row's tooltip. */
  title?: string;
  /** A small picture before the name (a 24 px thumbnail). */
  thumb?: ReactNode;
  onOpen: () => void;
}

/** Things opened before, newest first: one row each, name then where it is. */
export function RecentList({ title, items }: { title: string; items: RecentItem[] }) {
  const head = useId();
  if (items.length === 0) return null;
  return (
    <nav className={s.recent} aria-labelledby={head}>
      <h3 id={head} className={s.title}>
        {title}
      </h3>
      <ul className={s.list}>
        {items.map((i) => (
          <li key={i.key}>
            <button type="button" className={s.item} title={i.title} onClick={i.onOpen}>
              {i.thumb}
              <span className={s.name}>{i.name}</span>
              {i.detail && <span className={s.detail}>{i.detail}</span>}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
