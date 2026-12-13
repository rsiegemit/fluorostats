import clsx from "clsx";
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type RefObject } from "react";
import { GripVertical, Plus } from "lucide-react";
import { ICON, ICON_LG } from "@/components/icon";
import { useNavigate } from "react-router-dom";
import { useApp } from "@/app/store";
import { dirname } from "@/lib/format";
import { viewWillChange } from "@/lib/focusRescue";
import { FolderPicker } from "@/features/library/FolderPicker";
import { ConditionHeader, unreadableNoteId } from "./ConditionHeader";
import { type Action, type Condition, type Draft, experimentBlanks, stackName } from "./model";
import type { MappedProblem } from "./problems";
import type { StackSelection } from "./selection";
import { keyboardMove } from "./stackEdits";
import { StackTile } from "./StackTile";
import type { ConditionDrag } from "./useConditionDrag";
import type { TileDrag } from "./useTileDrag";
import s from "./ConditionRow.module.css";
import { ROLE } from "@/api/types";
import { shownConditionNames, withoutCondition, withoutSharedWords } from "./naming";
import { distinctNames, fitNames } from "@/lib/distinctNames";
import { canvasFont, textMeasurer } from "@/lib/textFit";

/** About as many characters of a caption as a tile shows: on its 96 px tile, and on the 56 px tile of a short window. */
const TILE_CHARS = 14;
const COMPACT_TILE_CHARS = 6;
/** The tallest window whose tiles are compact, in CSS px, and its media query (ConditionRow.module.css, kept in step). */
const COMPACT_MAX_HEIGHT = 899;
const COMPACT = `(max-height: ${COMPACT_MAX_HEIGHT}px)`;

const subscribeCompact = (on: () => void) => {
  const query = window.matchMedia?.(COMPACT);
  query?.addEventListener("change", on);
  return () => query?.removeEventListener("change", on);
};
/** Whether the tiles are compact, so their captions are cut apart at the width they have. */
const useCompactTiles = () => useSyncExternalStore(subscribeCompact, () => !!window.matchMedia?.(COMPACT).matches);

/** The room a tile's caption has, as its label field draws it: its text width in px and its font. Null until laid out. */
function useCaptionRoom(tiles: RefObject<HTMLDivElement | null>, compact: boolean): { width: number; font: string } | null {
  const [room, setRoom] = useState<{ width: number; font: string } | null>(null);
  useLayoutEffect(() => {
    const read = () => {
      const field = tiles.current?.querySelector<HTMLInputElement>("input[aria-label^=\"Label for\"]");
      if (!field || !field.clientWidth) return;
      const css = getComputedStyle(field);
      const inField = field.clientWidth - parseFloat(css.paddingLeft || "0") - parseFloat(css.paddingRight || "0");
      // the caption is drawn in the field's box, which the full layout's field overhangs (a compact box has no width of its own)
      const box = field.parentElement?.clientWidth ?? 0;
      const width = box > 0 ? Math.min(inField, box) : inField;
      const font = canvasFont(css);
      setRoom((was) => (was && was.width === width && was.font === font ? was : { width, font }));
    };
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, [tiles, compact]);
  return room;
}

/** `names` cut to the px the caption has (`room`), measured as drawn; by `chars` characters before it is laid out. */
function fittedCaptions(names: readonly string[], room: { width: number; font: string } | null, chars: number): string[] {
  const ctx = room ? textMeasurer() : null;
  if (!room || !ctx) return distinctNames(names, chars);
  ctx.font = room.font;
  const fits = (s: string) => ctx.measureText(s).width <= room.width;
  // from about as many characters as the width holds, so only a few lengths are tried
  const sample = "abcdefghijklmnopqrstuvwxyz 0123456789_";
  const start = Math.min(Math.max(0, ...names.map((n) => n.length)), Math.ceil(room.width / (ctx.measureText(sample).width / sample.length)) + 2);
  return fitNames(names, start, fits);
}

export interface ConditionRowProps {
  draft: Draft;
  condition: Condition;
  index: number;
  dispatch: (a: Action) => void;
  problems: MappedProblem[];
  usesBlanks: boolean;
  /** No condition has a blank, which the sheet says once. */
  noBlankSaid?: boolean;
  usesExtras: boolean;
  colorable: boolean;
  /** Its colour as the board and the figures draw it (`draftColors`). */
  hex?: string;
  selection: StackSelection;
  drag: TileDrag;
  /** Reordering whole conditions by their grip. */
  move: ConditionDrag;
  /** Where pickers start when the condition has no stacks yet. */
  startFolder: string | null;
  /** Say a keyboard move out loud (a live region). */
  announce: (text: string) => void;
  /** Leave stacks out of the run (with an Undo). */
  onLeaveOut: (stackIds: string[]) => void;
  /** Remove this condition and its stacks (with an Undo). */
  onRemove: () => void;
  /** Why the server cannot read a stack, or the analysis cannot measure one (`unfit`), by path. */
  unreadable: ReadonlyMap<string, string>;
  /** The stacks read that the analysis cannot measure (a 2D image for an analysis of depth, a flat stack). */
  unfit?: ReadonlySet<string>;
}

/** The line showing where a dragged condition would land: above this row, or below the last. */
function dropClass({ move, index, draft }: ConditionRowProps): string | undefined {
  if (move.moving === null || move.target === null) return undefined;
  if (move.target === index) return s.dropBefore;
  return index === draft.conditions.length - 1 && move.target === index + 1 ? s.dropAfter : undefined;
}

/** One condition: a grip to reorder it (drag, or ↑ ↓), its header, and its stacks as tiles. */
export function ConditionRow(p: ConditionRowProps) {
  const { condition: c, dispatch, drag, draft } = p;
  const [picker, setPicker] = useState<"stacks" | "blank" | null>(null);
  const here = c.stacks[0]?.path ?? c.blanks[0];
  const start = here ? dirname(here) : p.startFolder;
  const name = c.name || `condition ${p.index + 1}`;

  const onGripKey = (ev: KeyboardEvent) => {
    if (ev.key !== "ArrowUp" && ev.key !== "ArrowDown") return;
    ev.preventDefault();
    dispatch({ type: "moveCondition", id: c.id, delta: ev.key === "ArrowUp" ? -1 : 1 });
  };

  return (
    <section
      id={`cond-${c.id}`}
      className={clsx(s.row, dropClass(p))}
      aria-label={`Condition ${c.name || p.index + 1}`}
      data-moving={p.move.moving === c.id || undefined}
      {...p.move.row(p.index)}
    >
      <button
        type="button"
        className={s.grip}
        aria-label={`Move ${name} up or down`}
        aria-keyshortcuts="ArrowUp ArrowDown"
        title="Drag, or move with ↑ and ↓"
        onKeyDown={onGripKey}
        {...p.move.grip(c)}
      >
        <GripVertical {...ICON} aria-hidden="true" />
      </button>
      <ConditionHeader
        condition={c}
        shownName={shownConditionNames(draft.conditions.map((x) => x.name))[p.index] ?? c.name}
        isControl={draft.control === c.id}
        dispatch={dispatch}
        problems={p.problems}
        unreadable={p.unreadable}
        usesBlanks={p.usesBlanks}
        noBlankSaid={p.noBlankSaid}
        usesExtras={p.usesExtras}
        colorable={p.colorable}
        hex={p.hex}
        blankPool={experimentBlanks(draft)}
        blankOver={drag.blankOver === c.id}
        blankDrop={drag.blank(c)}
        onChooseBlank={() => setPicker("blank")}
        onLeaveOut={p.onLeaveOut}
        onRemove={p.onRemove}
      />
      <Tiles {...p} onAdd={() => setPicker(picker === "stacks" ? null : "stacks")} adding={picker === "stacks"} />
      {picker && (
        <div className={s.picker}>
          <ConditionPicker kind={picker} condition={c} dispatch={dispatch} start={start} onClose={() => setPicker(null)} />
        </div>
      )}
    </section>
  );
}

function Tiles({ draft, condition: c, dispatch, usesExtras, selection, drag, announce, onLeaveOut, onAdd, adding, problems, unreadable, unfit }: ConditionRowProps & { onAdd: () => void; adding: boolean }) {
  const slot = drag.slot?.id === c.id ? drag.slot.index : null;
  const addRef = useRef<HTMLDivElement>(null);
  const alone = useAloneOnRow(addRef);
  // each caption without the condition's name (the row's header says it), then cut apart from its neighbours'
  const compact = useCompactTiles();
  const own = c.stacks.map((st) => withoutCondition(stackName(st), c.name));
  // a compact tile has room for a few characters: the words every stack of the row shares go first
  const tiles = useRef<HTMLDivElement>(null);
  const room = useCaptionRoom(tiles, compact);
  // cut by the px each caption draws, so it is never cut again by its box's ellipsis (long, unicode and numeric names)
  const captions = fittedCaptions(compact ? withoutSharedWords(own) : own, room, compact ? COMPACT_TILE_CHARS : TILE_CHARS);
  const missing = new Set(problems.filter((p) => p.missing).flatMap((p) => p.stackIds));
  const openInExplore = useOpenInExplore();
  const move = (stackId: string, key: string) => {
    const action = keyboardMove(draft, stackId, key);
    if (!action || action.type !== "moveStacks") return;
    dispatch(action);
    const to = draft.conditions.find((x) => x.id === action.to);
    announce(to && to.id !== c.id ? `Moved to ${to.name}.` : "Moved.");
    // The tile re-mounts where it lands; keep the keyboard on it.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-stack="${stackId}"] [role="button"]`)?.focus());
  };
  return (
    <div ref={tiles} className={s.tiles} {...drag.row(c)}>
      {c.stacks.map((st, i) => (
        <div key={st.id} data-stack={st.id} className={s.tileSlot}>
          <StackTile
            stack={st}
            shortName={captions[i]!}
            selected={selection.ids.includes(st.id)}
            lifted={!!drag.dragging?.includes(st.id)}
            slotBefore={slot === i}
            usesExtras={usesExtras}
            missing={missing.has(st.id)}
            unreadable={unreadable.get(st.path)}
            unfit={unfit?.has(st.path)}
            describedBy={unreadableNoteId(c.id)}
            drag={drag}
            onSelect={(mods) => selection.click(st.id, mods)}
            onMove={(key) => move(st.id, key)}
            onExtra={(extra) => dispatch({ type: "setRole", id: c.id, stackId: st.id, role: extra ? ROLE.aux : ROLE.primary })}
            onKeep={() => dispatch({ type: "dismissSuggestion", id: c.id, stackId: st.id })}
            onLabel={(label) => dispatch({ type: "setLabel", id: c.id, stackId: st.id, label })}
            onLeaveOut={() => onLeaveOut([st.id])}
            onOpen={() => openInExplore(st.path)}
          />
        </div>
      ))}
      <div ref={addRef} className={clsx(s.tile, alone && s.addRow, slot !== null && slot >= c.stacks.length && s.slotBefore)}>
        <button type="button" className={s.add} aria-expanded={adding} aria-label={`Add stacks to ${c.name || "this condition"}`} onClick={onAdd}>
          <Plus {...ICON_LG} aria-hidden="true" />
        </button>
        <span className={s.addText}>
          <span className={s.addLong}>Add stacks</span>
          {/* a compact tile has room for the verb alone; the button names the condition in full */}
          <span className={s.addShort} aria-hidden="true">
            Add
          </span>
        </span>
      </div>
    </div>
  );
}

/** Open a stack in Explore (a tile's double-click), as Finder opens a file. */
function useOpenInExplore() {
  const navigate = useNavigate();
  const openStack = useApp((st) => st.openStack);
  return (path: string) => {
    openStack(path);
    viewWillChange();
    navigate("/");
  };
}

/**
 * Whether the element under `ref` wrapped onto a row of its own after the tiles: the Add
 * stacks tile then becomes a one-line action under them rather than an orphan square.
 */
function useAloneOnRow(ref: RefObject<HTMLElement | null>): boolean {
  const [alone, setAlone] = useState(false);
  useLayoutEffect(() => {
    const row = ref.current?.parentElement;
    if (!row) return;
    const check = () => {
      const tiles = row.querySelectorAll<HTMLElement>("[data-tile]");
      const last = tiles[tiles.length - 1];
      // whether a square (a tile's width, after the gap) would fit beside the last tile: asked of
      // the square, not of the one-line form, so the two never flip back and forth
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
      const box = last?.getBoundingClientRect();
      setAlone(!!box && row.getBoundingClientRect().right - box.right < gap + box.width);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(row);
    return () => ro.disconnect();
  });
  return alone;
}

interface PickerProps {
  kind: "stacks" | "blank";
  condition: Condition;
  dispatch: (a: Action) => void;
  start: string | null;
  onClose: () => void;
}

function ConditionPicker({ kind, condition: c, dispatch, start, onClose }: PickerProps) {
  const name = c.name || "this condition";
  const pickBlank = (path: string) => {
    dispatch({ type: "addBlank", id: c.id, path });
    onClose();
  };
  const pickStacks = (paths: string[]) => {
    dispatch({ type: "addStacks", id: c.id, paths });
    onClose();
  };
  if (kind === "blank") return <FolderPicker title={`Blank for ${name}`} start={start} mode={{ kind: "stack", onPick: pickBlank }} onCancel={onClose} />;
  return <FolderPicker title={`Add stacks to ${name}`} start={start} mode={{ kind: "stacks", onPick: pickStacks }} onCancel={onClose} />;
}
