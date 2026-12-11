/** The landmarks (and dialogs) a floating menu or tooltip is placed inside, so it is never content outside every landmark (axe `region`). */
export const FLOAT_HOME = "main, aside, nav, header, footer, section[aria-label], section[aria-labelledby], [role='region'], [role='complementary'], dialog, [role='dialog']";

/** Where a floating panel of `anchor` is placed: its anchor's landmark (it is drawn fixed, so no scroller clips it), else the page. */
export const floatHome = (anchor: Element | null | undefined): HTMLElement => anchor?.closest<HTMLElement>(FLOAT_HOME) ?? document.body;
