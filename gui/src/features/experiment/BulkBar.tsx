import { X } from "lucide-react";
import { ICON } from "@/components/icon";
import { Button, IconButton, Menu } from "@/components";
import type { Action } from "./model";
import { flatStacks } from "./stackEdits";
import s from "./BulkBar.module.css";
import { ROLE } from "@/api/types";
import type { Draft } from "./draft";

interface BulkBarProps {
  draft: Draft;
  ids: string[];
  usesExtras: boolean;
  dispatch: (a: Action) => void;
  onClear: () => void;
  onLeaveOut: (ids: string[]) => void;
}

/** What to do with the selected stacks: move them, mark them as extra fields, or leave them out. */
export function BulkBar({ draft, ids, usesExtras, dispatch, onClear, onLeaveOut }: BulkBarProps) {
  const chosen = flatStacks(draft).filter(({ stack }) => ids.includes(stack.id));
  const allExtra = chosen.every(({ stack }) => stack.role === ROLE.aux);
  const n = ids.length;
  return (
    <div className={s.bar} role="toolbar" aria-label="Selected stacks">
      <span className={s.count} aria-live="polite">
        {n === 1 ? "1 stack selected" : `${n} stacks selected`}
      </span>
      <Menu
        label="Move to"
        value=""
        items={draft.conditions.map((c) => ({ value: c.id, label: c.name || "Unnamed condition" }))}
        onChange={(to) => {
          const target = draft.conditions.find((c) => c.id === to);
          dispatch({ type: "moveStacks", stackIds: ids, to, index: target?.stacks.length ?? 0 });
        }}
      >
        Move to
      </Menu>
      {usesExtras && (
        <Button variant="quiet" onClick={() => dispatch({ type: "setRoles", stackIds: ids, role: allExtra ? ROLE.primary : ROLE.aux })}>
          {allExtra ? "Count as stacks" : "Mark as extra field"}
        </Button>
      )}
      <Button variant="quiet" onClick={() => onLeaveOut(ids)}>
        Leave out of the run
      </Button>
      <IconButton size="sm" label="Clear the selection" icon={<X {...ICON} />} onClick={onClear} />
    </div>
  );
}
