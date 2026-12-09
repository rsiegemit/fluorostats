import { Search } from "lucide-react";
import { ICON_LG } from "@/components/icon";
import { Kbd } from "@/components";
import s from "./CommandPalette.module.css";

interface PaletteSearchProps {
  query: string;
  onQueryChange: (query: string) => void;
  /** The id of the list this input controls. */
  listId: string;
  /** The id of the active option, if there is one. */
  activeId: string | undefined;
}

/** The palette's search box: a combobox over the results list. */
export function PaletteSearch({ query, onQueryChange, listId, activeId }: PaletteSearchProps) {
  return (
    <div className={s.searchRow}>
      <Search {...ICON_LG} className={s.searchIcon} aria-hidden="true" />
      <input
        className={s.input}
        autoFocus
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        placeholder="Search actions, stacks and runs"
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        spellCheck={false}
      />
      <Kbd>esc</Kbd>
    </div>
  );
}
