import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Segmented } from "@/components";
import s from "./SummaryTab.module.css";

export interface MoreView {
  key: string;
  /** Its name on the switch: one or two words. */
  label: string;
  /** The view; it may draw nothing for this run (a section of another analysis), and is then not offered. */
  node: ReactNode;
}

/** The keys of the views whose box drew something, in their order. */
const drawn = (box: HTMLElement | null, views: readonly MoreView[]): string[] => (box ? views.filter((v) => (box.querySelector(`[data-view="${v.key}"]`)?.childElementCount ?? 0) > 0).map((v) => v.key) : []);

/**
 * The run's views beyond the board, one at a time behind a switch (as Tables chooses a table),
 * never stacked down the page: each analysis offers only the views it draws, found as they
 * render (a view's table may arrive after the board). One view alone shows without a switch.
 */
export function MoreViews({ views, ...owner }: { views: readonly MoreView[]; chosen?: string | null; onChoose?: (key: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [present, setPresent] = useState<string[]>([]);
  const [own, setOwn] = useState<string | null>(null);
  // the view chosen here, or by the board that holds the switch (a link to the tests opens them)
  const chosen = owner.onChoose ? (owner.chosen ?? null) : own;
  const setChosen = owner.onChoose ?? setOwn;
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const update = () => setPresent((was) => {
      const now = drawn(el, views);
      return now.join("|") === was.join("|") ? was : now;
    });
    update();
    if (typeof MutationObserver === "undefined") return;
    const mo = new MutationObserver(update);
    mo.observe(el, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [views]);
  const shown = chosen && present.includes(chosen) ? chosen : (present[0] ?? null);
  const options = views.filter((v) => present.includes(v.key)).map((v) => ({ value: v.key, label: v.label }));
  const section = useRef<HTMLElement>(null);
  // a view chosen below the fold comes into view, never a tab that changes nothing the user can see (walk-4 N4)
  const choose = (key: string) => {
    setChosen(key);
    requestAnimationFrame(() => section.current?.scrollIntoView?.({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
  };
  return (
    <section ref={section} className={s.more} aria-label="More views of this run" hidden={!present.length}>
      {options.length > 1 && (
        <div className={s.moreBar}>
          <Segmented label="More views" size="sm" value={shown ?? ""} onChange={choose} options={options} />
        </div>
      )}
      <div ref={box}>
        {views.map((v) => (
          <div key={v.key} data-view={v.key} hidden={v.key !== shown}>
            {v.node}
          </div>
        ))}
      </div>
    </section>
  );
}
