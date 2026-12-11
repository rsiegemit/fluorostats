import { useState } from "react";
import clsx from "clsx";
import { Plus, X } from "lucide-react";
import { ICON } from "@/components/icon";
import { IconButton } from "@/components";
import { scrollToTop } from "@/lib/scrollWithin";
import type { MetricSpec } from "../summaryModel";
import { effectText, gist, strongestMeasures } from "./findings";
import { panelId } from "./ResultPanel";
import type { Board, PanelTool } from "./useBoard";
import s from "./ResultList.module.css";

const OPEN_GIST: Record<PanelTool, string> = { compare: "Comparing conditions", plan: "Planning sample size" };


/** Scroll the board, and only the board (never the window), to a measure's panel. */
const reveal = (column: string) =>
  requestAnimationFrame(() => {
    const panel = document.getElementById(panelId(column));
    if (panel) scrollToTop(panel, !matchMedia("(prefers-reduced-motion: reduce)").matches);
  });

/** The results on the board, each with its gist; the measures recorded but not on it fold below. */
export function ResultList({ board, onShow }: { board: Board; onShow: () => void }) {
  const [more, setMore] = useState(false);
  // by column: the board's usual measures are other objects than the same measures in `all`
  const rest = board.all.filter((m) => !board.shown.some((x) => x.column === m.column));
  const go = (column: string) => {
    onShow();
    reveal(column);
  };
  return (
    <nav className={s.nav} aria-label="Results">
      <p className={s.order}>Strongest first</p>
      <ul className={s.list}>
        {strongestMeasures(board.shown, board.testsOf).map((m) => (
          <ShownItem key={m.column} board={board} metric={m} onGo={() => go(m.column)} />
        ))}
      </ul>
      {rest.length > 0 && (
        <button type="button" className={s.more} aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? "Fewer measures" : `${rest.length} more measure${rest.length === 1 ? "" : "s"}`}
        </button>
      )}
      {more && (
        <ul className={s.list} aria-label="Measures to add">
          {rest.map((m) => (
            <li key={m.column} className={s.item}>
              <button
                type="button"
                data-go
                className={s.row}
                title={m.help || undefined}
                onClick={() => {
                  board.toggle(m.column, true);
                  go(m.column);
                }}
              >
                <span className={s.name}>{m.label}</span>
              </button>
              <Plus {...ICON} className={s.plus} aria-hidden="true" />
            </li>
          ))}
          <li>
            <button type="button" className={s.reset} onClick={board.resetMeasures}>
              Usual measures
            </button>
          </li>
        </ul>
      )}
    </nav>
  );
}

function ShownItem({ board, metric: m, onGo }: { board: Board; metric: MetricSpec; onGo: () => void }) {
  // One tool is in progress at a time in the index: the figure sheet, while it is up, over a tool opened on a panel.
  const making = board.figure === m.column;
  const open = !board.figure && board.open?.column === m.column ? board.open.tool : null;
  const tests = board.testsOf(m.column);
  const effect = effectText(tests, board.groupsOf(m.column));
  const words = open ? OPEN_GIST[open] : making ? "Making a figure" : gist(board.groupsOf(m.column), tests);
  // one line each: the effect in words is the row's tooltip (and read out), not a second line
  const more = !open && !making && effect ? ` · ${effect}` : "";
  return (
    <li className={s.item}>
      <button type="button" data-go className={clsx(s.row, (open || making) && s.on)} aria-current={open || making ? "true" : undefined} onClick={onGo}>
        <span className={s.name}>{m.label}</span>
        <span className={s.gist} title={more ? `${words}${more}` : undefined}>
          {words}
          {more && <span className="visually-hidden">{more}</span>}
        </span>
      </button>
      <span className={s.remove}>
        <IconButton size="sm" label={`Take ${m.label} off the board`} icon={<X {...ICON} />} onClick={() => board.toggle(m.column, false)} />
      </span>
    </li>
  );
}
