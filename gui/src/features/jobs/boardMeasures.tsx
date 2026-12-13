// The palette's measures of a run's board: found by their names and the words people type for them ("λ", "AUC",
// "censored"); chosen, the run's board opens and the measure's card is scrolled into view.

import { ChartColumn } from "lucide-react";
import type { Analysis } from "@/api/types";
import { ICON_LG } from "@/components/icon";
import { panelId } from "@/features/results/board/ResultPanel";
import { metricInfo } from "@/lib/metrics";
import type { Command, Go } from "./paletteCommands";

/** Words for a measure its dictionary label does not hold, by the measure's own column (never an analysis's id). */
const MEASURE_WORDS: readonly [RegExp, string][] = [
  [/^lambda/, "lambda λ penetration constant decay length fit censored beyond the stack"],
  [/^auc/, "auc area under the curve depth window"],
  [/^n_/, "count number how many"],
];

/** How long a chosen measure waits for its card to be drawn (the run's tables load first). */
const CARD_WAIT_MS = 15_000;

/** Once the board has drawn the card with id `id`, scroll it into view and put focus on it, so the keyboard and a
    screen reader land where the eye does; nothing if it never comes (the measure is not on this run's board). */
export function scrollToCard(id: string, waitMs = CARD_WAIT_MS): void {
  const until = performance.now() + waitMs;
  const look = () => {
    const card = document.getElementById(id);
    if (!card) {
      if (performance.now() < until) requestAnimationFrame(look);
      return;
    }
    card.scrollIntoView({ block: "start", behavior: "smooth" });
    if (!card.hasAttribute("tabindex")) card.setAttribute("tabindex", "-1");
    card.focus({ preventScroll: true });
  };
  requestAnimationFrame(look);
}

/** Each measure `analysis` reports, as a command opening the board of the run `runQuery` ("job=…") on its card: the
    board's own measures (`columns`, its table's: every window, the absolute AUC beside the normalised: r14 walk-6 L23)
    once read, else the catalog's. */
export function measureCommands(analysis: Analysis | undefined, runQuery: string | null, group: string, go: Go, columns: readonly string[] = []): Command[] {
  if (!analysis || !runQuery) return [];
  // every measure the run tests: the main family, those tested separately, and those a setting switches on
  const catalog = [...analysis.tested_metrics, ...(analysis.secondary_metrics ?? []), ...Object.values(analysis.optional_metrics ?? {}).flat()];
  const measures = [...new Set(columns.length ? columns : catalog)];
  return measures.map((column, i) => {
    const info = metricInfo(column, analysis.id);
    const extra = MEASURE_WORDS.filter(([re]) => re.test(column)).map(([, words]) => words);
    return {
      id: `measure:${column}`,
      group,
      title: info.label,
      detail: analysis.title,
      keywords: [column.replace(/_/g, " "), info.help, ...extra].join(" "),
      icon: i === 0 ? <ChartColumn {...ICON_LG} aria-hidden="true" /> : null,
      run: () => {
        go(`/results?${runQuery}`)();
        scrollToCard(panelId(column));
      },
    };
  });
}
