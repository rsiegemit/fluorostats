// Words the interface says in more than one place, written once so they never drift apart.

import { APP_NAME } from "./appName";

/** The folders the app may read, as Home and the folder picker name them. */
export const READABLE_FOLDERS = `Folders ${APP_NAME} may read`;

/** Where a refused file is, in the server's refusal's own words (`gui/security.refusal`; held by tests/test_literals.py). */
export const OUTSIDE_READABLE = `outside the folders ${APP_NAME} may read`;

/** The one name of the folder the app keeps its own runs in (the server's work folder): Settings, the pickers, Experiment's
    "Save in", the command dialogs and the data ask all say this, never "Results folder" or "the other runs". */
export const RUNS_FOLDER = `${APP_NAME} runs`;

/** How a dataset is laid out, the one sentence Home, Experiment, the help and a failed run's remedy say it in. */
export const DATASET_LAYOUT = "one sub-folder per condition, or one folder of stacks named by condition (A_1, A_2, B_1)";

/** The action that opens an earlier run's folder. */
export const OPEN_RESULTS_FOLDER = "Open a results folder";

/** The setting that turns the viewer's one-letter keys on or off. */
export const SINGLE_KEYS = "Single-key shortcuts";

/** The level below which a q (or p) is a clear result, everywhere (`stats.ALPHA`; held equal by tests/test_literals.py). */
export const ALPHA = 0.05;

/** A p or q this close to `ALPHA` (relative) is `ALPHA` itself, not clear (`stats.ALPHA_REL_TOL`; held equal by tests/test_literals.py). */
export const ALPHA_REL_TOL = 1e-12;

/** The level of every interval a run or a table command writes (`stats.CI`; held equal by tests/test_literals.py). */
export const CI_LEVEL = 0.95;

/** That level in words, as every label and sentence writes it: "95%". */
export const CI_WORDS = `${Math.round(CI_LEVEL * 100)}%`;

/** A measure the run tested in a family of its own (`stats_omnibus` "secondary"), and how its tests stand to the main
    ones: the one pair of words the board, the tables, the figure captions and Methods say it in. */
export const SWITCHED_ON = "switched on for this run";
export const SEPARATELY = "tested separately";

/** The correction of a family of one test. */
export const SINGLE_TEST = "a single test, not corrected";

/** The title of the question a run whose input folder moved asks before it runs again (Repeat, Run again). */
export const MOVED_INPUT = "The folder this run read has moved";

/** Why Run left a file out of a run, recorded with it: a label image or mask (Experiment's Run question), counted as such on the run's header. */
export const LABELS_WHY = "a label image or mask, not an image to measure";

/** A depth profile's two measures in words: each chart's axis title and the profile tables' columns (r13 walk-6 M5). */
export const PROFILE_AXES = {
  normalized: "Intensity relative to the surface",
  bg_subtracted: "Background-subtracted intensity",
} as const;

/** Below this many samples a condition's spread reads as SD, not SEM: an SEM bar that small hides how far samples scatter. */
export const SD_BELOW_N = 10;
