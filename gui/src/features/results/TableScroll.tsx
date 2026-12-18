import { useLayoutEffect, useState, type ReactNode } from "react";
import ct from "./ContrastsTable.module.css";

/**
 * A results table's sideways scroll box. While its table is wider than the box, the box is a named group in the Tab order (a group,
 * not a region: the section round it is often the region of that name)
 * with a focus ring, so a keyboard can scroll it (axe "scrollable-region-focusable", design r5 R5-2); a table that fits adds
 * no stop.
 */
export function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    if (!box) return;
    const check = () => setWide(box.scrollWidth > box.clientWidth + 1);
    check();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(check);
    const observe = () => {
      ro?.disconnect();
      ro?.observe(box);
      if (box.firstElementChild) ro?.observe(box.firstElementChild);
    };
    observe();
    // another table in the box, or rows and columns changed, with the box its size: measured again (r3 L3)
    const mo = new MutationObserver(() => {
      observe();
      check();
    });
    mo.observe(box, { childList: true, subtree: true });
    return () => {
      ro?.disconnect();
      mo.disconnect();
    };
  }, [box]);
  return (
    <div ref={setBox} className={ct.scroll} {...(wide && { tabIndex: 0, role: "group", "aria-label": label })}>
      {children}
    </div>
  );
}
