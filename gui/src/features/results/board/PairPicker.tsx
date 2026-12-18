import { ChevronDown } from "lucide-react";
import { ICON_STRONG } from "@/components/icon";
import type { Pair } from "./compare";
import s from "./Board.module.css";
import { columnLabel } from "@/lib/columnLabel";

interface Props {
  /** The words around the two choices: "Compare A with B", "Plan for A against B". */
  lead: string;
  join: string;
  names: string[];
  pair: Pair;
  onChange: (p: Pair) => void;
}

/** A sentence whose two conditions are choices: "Compare [Gel B 1.5 % ▾] with [Gel A ▾]". */
export function PairPicker({ lead, join, names, pair, onChange }: Props) {
  const choice = (value: string, other: string, label: string, set: (v: string) => Pair) => (
    <span className={s.choice}>
      {/* cut with an ellipsis when it is long (Board.module.css), so its whole name is its title; a screen reader reads the option itself */}
      <select value={value} aria-label={label} title={value} onChange={(e) => onChange(set(e.target.value))}>
        {/* every condition in both, the one the other choice holds disabled: the lists read alike (r9 S30) */}
        {names.map((n) => (
          <option key={n} value={n} disabled={n === other}>
            {n}
          </option>
        ))}
      </select>
      <ChevronDown {...ICON_STRONG} aria-hidden="true" />
    </span>
  );
  return (
    <p className={s.picker}>
      {lead} {choice(pair.a, pair.b, columnLabel("group_a", null), (a) => ({ ...pair, a }))} {join} {choice(pair.b, pair.a, columnLabel("group_b", null), (b) => ({ ...pair, b }))}
    </p>
  );
}
