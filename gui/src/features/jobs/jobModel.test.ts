import { DATASET_LAYOUT } from "@/lib/copy";
import { OVERDUE } from "@/lib/eta";
import type { Job, JobStatus } from "@/api/types";
import {
  remainingSeconds,
  remainingText,
  durationSeconds,
  emptyStream,
  errorInWords,
  failureAdvice,
  stoppedSummary,
  fmtWhen,
  isActive,
  isFinal,
  lastEnded,
  lastRunText,
  LOG_LIMIT,
  runsToday,
  newlyFinished,
  parseJobEvent,
  progress,
  progressText,
  reduceStream,
  resultsHref,
  sortJobs,
  viewedJob,
  upsertJob,
} from "./jobModel";

const job = (patch: Partial<Job> = {}): Job => ({
  id: "j1",
  kind: "depth",
  label: "Agar dextran",
  status: "running",
  created: 1000,
  started: 1010,
  finished: null,
  returncode: null,
  output_dir: "/out",
  total: 12,
  done: 2,
  error: null,
  ...patch,
});

describe("status vocabulary", () => {
  it("separates active from final states", () => {
    expect(isActive("queued")).toBe(true);
    expect(isActive("running")).toBe(true);
    expect(isFinal("succeeded")).toBe(true);
    expect(isFinal("interrupted")).toBe(true);
    expect(isFinal("running")).toBe(false);
  });
});

describe("the last run, when nothing runs", () => {
  const now = new Date(2026, 11, 8, 12, 0);
  const at = (h: number, m: number, dayOffset = 0) => new Date(2026, 11, 8 + dayOffset, h, m).getTime() / 1000;

  it("picks the run that ended last, ignoring active ones", () => {
    const jobs = [
      job({ id: "old", status: "succeeded", created: at(9, 0), finished: at(9, 30) }),
      job({ id: "new", status: "failed", created: at(8, 0), finished: at(11, 49) }),
      job({ id: "live", status: "running", created: at(11, 55) }),
    ];
    expect(lastEnded(jobs)?.id).toBe("new");
    expect(lastEnded([job()])).toBeNull();
  });

  it("says how and when it ended, in words", () => {
    expect(lastRunText(job({ status: "succeeded", finished: at(11, 49) }), now)).toBe("Last run finished 11:49");
    expect(lastRunText(job({ status: "failed", finished: at(14, 2, -1) }), now)).toBe("Last run failed yesterday 14:02");
    expect(lastRunText(job({ status: "cancelled", finished: at(9, 5, -5) }), now)).toBe("Last run was stopped Thu 09:05");
  });

  it("counts the runs started today", () => {
    // dated by when each started; one queued yesterday that started after midnight counts today
    expect(runsToday([job({ started: at(8, 0) }), job({ created: at(23, 0, -1), started: at(0, 5) }), job({ started: at(23, 0, -1) })], now)).toBe(2);
  });
});

describe("progress", () => {
  it("reads done of total", () => {
    expect(progressText(job())).toBe("2 of 12 stacks");
    expect(progress(job()).fraction).toBeCloseTo(2 / 12);
  });

  it("clamps a count that overshoots the total", () => {
    expect(progress(job({ done: 12, total: 6, status: "succeeded" }))).toEqual({ done: 6, total: 6, fraction: 1 });
    expect(progressText(job({ done: 12, total: 6, status: "succeeded" }))).toBe("6 of 6 stacks");
  });

  it("says the run is writing its outputs once every stack is analysed", () => {
    expect(progressText(job({ done: 6, total: 6 }))).toBe("Writing tables and figures");
  });

  it("handles jobs without a known total", () => {
    expect(progress(job({ total: null, done: 3 })).fraction).toBeNull();
    expect(progressText(job({ total: null, done: 0 }))).toBe("Analysing");
    expect(progressText(job({ total: null, done: 1 }))).toBe("1 stack analysed");
    expect(progressText(job({ total: null, done: 0, status: "succeeded" }))).toBe("");
    expect(progressText(job({ status: "queued" }))).toBe("Waiting to start");
  });

  it("counts no stacks for a table or stack command", () => {
    expect(progressText({ ...job({ total: null, done: 30 }), kind: "power" })).toBe("Simulating");
    expect(progressText({ ...job({ total: null, done: 3 }), kind: "stats" })).toBe("Working");
    expect(progressText({ ...job({ total: null, done: 30, status: "succeeded" }), kind: "power" })).toBe("");
    expect(progressText({ ...job({ total: 2, done: 1 }), kind: "domains" })).toBe("1 of 2 stacks");
    // scoring a folder counts its images (r14 walk-4)
    expect(progressText({ ...job({ total: 8, done: 3 }), kind: "validate" })).toBe("3 of 8 images scored");
    expect(progressText({ ...job({ total: 1, done: 1, status: "succeeded" }), kind: "validate" })).toBe("1 of 1 image scored");
    expect(progressText({ ...job({ total: null, done: 0 }), kind: "validate" })).toBe("Working");
  });

  it("uses the singular for one stack", () => {
    expect(progressText(job({ total: 1, done: 0 }))).toBe("0 of 1 stack");
  });
});

describe("durations and times", () => {
  it("runs to now while running and to the end when finished", () => {
    expect(durationSeconds(job(), 1070)).toBe(60);
    expect(durationSeconds(job({ finished: 1040 }), 9999)).toBe(30);
    expect(durationSeconds(job({ started: null }), 1070)).toBeNull();
  });

  it("formats timestamps relative to today", () => {
    const now = new Date(2026, 11, 8, 15, 0);
    const at = (d: Date) => d.getTime() / 1000;
    expect(fmtWhen(at(new Date(2026, 11, 8, 11, 29)), now)).toBe("today 11:29");
    expect(fmtWhen(at(new Date(2026, 11, 7, 9, 5)), now)).toBe("yesterday 09:05");
    expect(fmtWhen(at(new Date(2026, 10, 3, 14, 2)), now)).toBe("3 Nov 2026");
    expect(fmtWhen(null, now)).toBe("—");
  });
});

describe("job lists", () => {
  it("sorts newest first and replaces or adds a job", () => {
    const a = job({ id: "a", created: 1 });
    const b = job({ id: "b", created: 2 });
    expect(sortJobs([a, b]).map((j) => j.id)).toEqual(["b", "a"]);
    expect(upsertJob([a, b], { ...a, status: "succeeded" }).find((j) => j.id === "a")?.status).toBe("succeeded");
    expect(upsertJob([a], b).map((j) => j.id)).toEqual(["b", "a"]);
    expect(upsertJob(undefined, a)).toEqual([a]);
  });

  it("finds jobs that went from active to final", () => {
    const before = new Map<string, JobStatus>([
      ["run", "running"],
      ["q", "queued"],
      ["old", "succeeded"],
    ]);
    const now = [job({ id: "run", status: "succeeded" }), job({ id: "q", status: "running" }), job({ id: "old", status: "succeeded" }), job({ id: "new", status: "failed" })];
    expect(newlyFinished(before, now).map((j) => j.id)).toEqual(["run"]);
  });

  it("links to a job's results", () => {
    expect(resultsHref("2026 a")).toBe("/results?job=2026%20a");
    expect(viewedJob("/results", "?job=2026%20a")).toBe("2026 a");
    expect(viewedJob("/results", "")).toBeNull();
    expect(viewedJob("/experiment", "?job=x")).toBe("x"); // its Running screen
    expect(viewedJob("/", "?job=x")).toBeNull();
  });
});

describe("event stream", () => {
  it("parses log and job events", () => {
    expect(parseJobEvent("log", JSON.stringify("  [A/primary] a1\n"))).toEqual({ type: "log", text: "  [A/primary] a1\n" });
    const j = job({ status: "succeeded" });
    expect(parseJobEvent("job", JSON.stringify(j))).toEqual({ type: "job", job: j });
  });

  it("rejects malformed events", () => {
    expect(parseJobEvent("log", "not json")).toEqual({ type: "invalid" });
    expect(parseJobEvent("log", "42")).toEqual({ type: "invalid" });
    expect(parseJobEvent("job", JSON.stringify({ nope: 1 }))).toEqual({ type: "invalid" });
    expect(parseJobEvent("other", JSON.stringify("x"))).toEqual({ type: "invalid" });
  });

  it("appends log text and ends on a final state", () => {
    let s = reduceStream(emptyStream, { type: "log", text: "a\n" });
    s = reduceStream(s, { type: "log", text: "b\n" });
    s = reduceStream(s, { type: "job", job: job() });
    expect(s).toMatchObject({ log: "a\nb\n", ended: false });
    s = reduceStream(s, { type: "job", job: job({ status: "failed" }) });
    expect(s.ended).toBe(true);
    expect(reduceStream(s, { type: "invalid" })).toBe(s);
  });

  it("keeps only the end of a very long log", () => {
    const s = reduceStream({ ...emptyStream, log: "x".repeat(LOG_LIMIT) }, { type: "log", text: "END" });
    expect(s.log.length).toBe(LOG_LIMIT);
    expect(s.log.endsWith("END")).toBe(true);
  });
});

describe("failure advice", () => {
  it("explains common failures in plain words", () => {
    expect(failureAdvice({ status: "failed", error: "No volume files found in /x" })).toBe(`Choose a folder that holds ${DATASET_LAYOUT}, and check that the stacks' file type is supported.`);
    expect(failureAdvice({ status: "failed", error: "File not found: a.oib" })).toMatch(/moved, renamed/);
    // a command's failure is fixed in its dialog, not in Experiment (M5)
    expect(failureAdvice({ status: "failed", error: "Missing option '--b'.", kind: "agreement" })).toMatch(/Change it where you set it up/);
    expect(failureAdvice({ status: "failed", error: "x", kind: "depth" })).toMatch(/in Experiment/);
    // an error inside the app never sends the user to fix the data or settings (r14 corr L-e)
    const internal = failureAdvice({ status: "failed", error: "FluoroStats stopped on an error of its own, not one in your data or settings. Run it again", kind: "quant2d" });
    expect(internal).not.toMatch(/Fix it in Experiment|at fault/);
    expect(internal).toMatch(/^Nothing in your data or settings needs changing/);
    expect(failureAdvice({ status: "failed", error: "MemoryError" })).toMatch(/out of memory/);
    expect(failureAdvice({ status: "failed", error: "boom" })).toMatch(/last lines of the log/);
    expect(failureAdvice({ status: "cancelled", error: null })).toMatch(/You stopped/);
    expect(failureAdvice({ status: "interrupted", error: null })).toMatch(/closed while this run was going, so it stopped part-way: you did not stop it/);
  });

  it("tells a score that found no ground truth which folder to choose, never to look for a column", () => {
    const error = "no label image in labels could be paired with a ground truth in data";
    const advice = failureAdvice({ status: "failed", error, kind: "validate" });
    expect(advice).toBe("No saved label image matched a ground truth in the folder chosen. Score again and choose the folder that holds the true label images: the data folder the run read, or a folder beside it.");
    expect(advice).not.toMatch(/column/);
    expect(failureAdvice({ status: "failed", error: "no label image in p has a ground truth of the same name in t", kind: "validate" })).toMatch(/^No saved label image matched/);
    // any other scoring failure is not a column either
    expect(failureAdvice({ status: "failed", error: "boom", kind: "validate" })).not.toMatch(/column/);
  });

  it("never sends a side run (a trend, a plan, a figure) back to Experiment", () => {
    for (const status of ["failed", "cancelled", "interrupted"] as const) {
      const advice = failureAdvice({ status, error: "--order 24 h: no such group", kind: "stats" });
      expect(advice).not.toMatch(/Experiment/);
    }
    expect(failureAdvice({ status: "failed", error: "boom", kind: "stats" })).toMatch(/where you set it up/);
    expect(failureAdvice({ status: "failed", error: "boom", kind: "depth" })).toMatch(/Experiment/);
  });
});

describe("a stopped run, in one plain sentence", () => {
  it("says how far it got and that no tables were written; a side run says it did not finish", () => {
    expect(stoppedSummary({ status: "cancelled", done: 6, total: 15, kind: "depth" })).toBe("Stopped after 6 of 15 stacks; no tables were written.");
    expect(stoppedSummary({ status: "cancelled", done: 1, total: 1, kind: "domains" })).toBe("Stopped after 1 of 1 stack; no tables were written.");
    expect(stoppedSummary({ status: "cancelled", done: 0, total: null, kind: "quant3d" })).toBe("Stopped before any stack was measured; no tables were written.");
    expect(stoppedSummary({ status: "cancelled", done: 0, total: 8, kind: "depth" })).toBe("Stopped before any stack was measured; no tables were written.");
    expect(stoppedSummary({ status: "cancelled", done: 3, total: null, kind: "depth" })).toBe("Stopped after 3 stacks; no tables were written.");
    expect(stoppedSummary({ status: "cancelled", done: 0, total: null, kind: "stats" })).toBe("Stopped before it finished, so nothing was written.");
    // the advice never says otherwise
    expect(failureAdvice({ status: "cancelled", error: null, kind: "depth" })).toBe("You stopped this run. Run it again from Experiment.");
  });
});

describe("errorInWords", () => {
  const params = [
    { name: "analyses", label: "Tests", flag: "--analysis", choice_labels: { stratified: "Within each stratum, pooled (Stouffer)" } },
    { name: "strata", label: "Compare within each", flag: "--stratum", choice_labels: null },
    { name: "reference", label: "Compare against", flag: "--reference", choice_labels: null },
  ];
  it("names each setting a refusal gives as a command-line option by its label", () => {
    expect(errorInWords("Error: --analysis stratified needs --stratum COLUMN (one or more)", params)).toBe("“Within each stratum, pooled (Stouffer)” needs “Compare within each” (one or more)");
    expect(errorInWords("the table has 3 groups (A, B, C); name the --reference group to compare with each of the others", params)).toBe("the table has 3 groups (A, B, C); name the “Compare against” group to compare with each of the others");
    expect(errorInWords("Error: --nope 3 is odd", params)).toBe("--nope 3 is odd");
  });
});

describe("remainingText", () => {
  const job = { id: "r", status: "running" as const, started: 1000, done: 3, total: 15 };
  it("projects the stacks so far onto the rest", () => {
    expect(remainingText(job, 1060)).toBe("about 4 min left");
  });
  it("counts down between stacks, never up, and projects again when one finishes", () => {
    const run = { ...job, id: "countdown" };
    expect(remainingSeconds(run, 1060)).toBe(240);
    expect(remainingSeconds(run, 1090)).toBe(210);
    // overdue with stacks still to start: "longer than estimated", never "a few seconds left" held for minutes (r13 walk-1 M-e)
    expect(remainingSeconds(run, 1400)).toBe(OVERDUE);
    expect(remainingText(run, 1400)).toBe("longer than estimated");
    expect(remainingSeconds({ ...run, done: 12 }, 1400)).toBe(100);
  });
  it("counts the run's workers: stacks finishing together early do not make it look nearly done", () => {
    // 8 side by side, 2 of 15 done at 17 s: a set of 8 under way, 13 to go, so about 13 × 17 / 8
    const run = { ...job, id: "parallel", workers: 8 };
    expect(remainingSeconds({ ...run, done: 2 }, 1017)).toBeCloseTo(27.6, 1);
    // without its workers known, the same run reads as one at a time
    expect(remainingSeconds({ ...run, id: "serial", workers: null, done: 2 }, 1017)).toBeCloseTo(110.5, 1);
  });
  it("never projects less than the stacks still to start take, each at least as long as the first", () => {
    const run = { ...job, id: "watched", workers: 8 };
    expect(remainingSeconds({ ...run, done: 0 }, 1010)).toBeNull();
    // the first finished at 11 s; 14 to go, in two sets of 8 still to run
    expect(remainingSeconds({ ...run, done: 1 }, 1011)).toBe(22);
  });
  it("is empty before a stack is done, when not running, or not started", () => {
    expect(remainingText({ ...job, done: 0 }, 1060)).toBe("");
    expect(remainingText({ ...job, status: "queued" }, 1060)).toBe("");
    expect(remainingText({ ...job, started: null }, 1060)).toBe("");
  });
});

describe("a 2D run's samples are images wherever its progress is said (r15 hardcoded G4)", () => {
  const run = { done: 2, total: 12, status: "running" as const };
  it("counts images in the progress and the stopped sentence when told the noun", () => {
    expect(progressText(run, "image")).toBe("2 of 12 images");
    expect(progressText({ ...run, total: 1, done: 0 }, "image")).toBe("0 of 1 image");
    expect(progressText({ ...run, total: null, done: 1 }, "image")).toBe("1 image analysed");
    expect(stoppedSummary({ ...run, status: "cancelled" }, "image")).toBe("Stopped after 2 of 12 images; no tables were written.");
    expect(stoppedSummary({ ...run, status: "cancelled", done: 0 }, "image")).toBe("Stopped before any image was measured; no tables were written.");
  });
});
