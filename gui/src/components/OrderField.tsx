import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";
import { joinItems, splitItems } from "@/lib/listItems";
import { ICON } from "./icon";
import { HintedSet } from "./HintedSet";
import s from "./SettingsForm.module.css";

/** A comma-separated order ("Day 1, Day 3, Day 7"; a name holding a comma quoted, `splitItems`) as its groups. */
export const parseOrder = (value: unknown): string[] => splitItems(value);

/** `list` with the item at `from` moved to `to`. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return [...list];
  const rest = list.filter((_, i) => i !== from);
  return [...rest.slice(0, to), list[from]!, ...rest.slice(to)];
}

interface OrderFieldProps {
  label: string;
  help?: string;
  value: unknown;
  /** Every group the table has: those not in the order can be put back in. */
  groups: readonly string[];
  onChange: (v: string) => void;
  /** Take focus when shown (its first group), for a form opened to set the order. */
  autoFocus?: boolean;
}

/** Groups in an order (a trend's): drag a row, or move it with its arrows; untick a group to leave it out. */
export function OrderField({ label, help, value, groups, onChange, autoFocus }: OrderFieldProps) {
  const order = parseOrder(value);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (!autoFocus) return;
    list.current?.querySelector<HTMLElement>("input")?.focus();
    list.current?.scrollIntoView?.({ block: "nearest" });
  }, [autoFocus]);
  const left = groups.filter((g) => !order.includes(g));
  const [dragged, setDragged] = useState<number | null>(null);
  const set = (next: string[]) => onChange(joinItems(next));
  return (
    <HintedSet label={label} help={help}>
      <ol ref={list} className={s.order}>
        {order.map((g, i) => (
          <li
            key={g}
            className={s.orderRow}
            draggable
            onDragStart={() => setDragged(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => dragged !== null && set(moveItem(order, dragged, i))}
            onDragEnd={() => setDragged(null)}
          >
            <GripVertical {...ICON} className={s.grip} aria-hidden="true" />
            <label className={s.check}>
              <input type="checkbox" checked onChange={() => set(order.filter((x) => x !== g))} />
              <span>{g}</span>
            </label>
            <button type="button" className={s.orderMove} aria-label={`Move ${g} earlier`} disabled={i === 0} onClick={() => set(moveItem(order, i, i - 1))}>
              <ArrowUp {...ICON} aria-hidden="true" />
            </button>
            <button type="button" className={s.orderMove} aria-label={`Move ${g} later`} disabled={i === order.length - 1} onClick={() => set(moveItem(order, i, i + 1))}>
              <ArrowDown {...ICON} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ol>
      {left.map((g) => (
        <label key={g} className={s.check}>
          <input type="checkbox" checked={false} onChange={() => set([...order, g])} />
          <span>{g}</span>
        </label>
      ))}
    </HintedSet>
  );
}
