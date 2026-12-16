// What a result panel's tools are called: the one word on its button, and the full name
// its tool's head, its tooltip and a reader say. One place, so that every view agrees.

export const TOOLS = {
  compare: { word: "Compare", name: "Compare conditions" },
  test: { word: "Test", name: "Test the conditions on this measure" },
  plan: { word: "Plan", name: "Plan sample size" },
  trend: { word: "Trend", name: "Test a trend" },
  agreement: { word: "Agree", name: "Agree with another measure" },
  figure: { word: "Figure", name: "Make a figure" },
  // the scoring command's own title (commands.py `validate`), held equal to the catalog's by a test
  score: { word: "Score", name: "Score against ground truth" },
} as const;

/** The copy button of a tool opened in place. */
export const COPY_SENTENCE = "Copy as a sentence";

/** The height of a panel's chart, opened or not: opening a tool never changes its row's height. */
export const PANEL_CHART_H = 220;
