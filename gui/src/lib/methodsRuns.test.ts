// Every Methods paragraph must be true for the run it describes. Each fixture in methodsRuns/ is a real
// run's run_config.json (names, folders and files replaced by neutral ones), with what the Record tab adds
// to it: the files its failures.csv names (`skipped`), the stacks left out before it ran and how many λ
// were right-censored (`facts`). The checks below compute what is true from the record itself, never from
// the generator, and hold every run kind to it: settings, grouping, n per condition, files left out,
// skipped or censored, channels, units and number formatting.

import { describe, expect, it } from "vitest";
import { methodsParagraph, type RunFacts } from "./analyses";
import { measuredInPixels } from "./dataNotes";
import { readRecord, type SkippedFile } from "./record";
import { analyzeRecord } from "@/features/analyze/methods";
import type { Analysis } from "@/api/types";

interface Fixture {
  config: Record<string, unknown>;
  skipped: SkippedFile[];
  facts: RunFacts;
}

const FIXTURES = import.meta.glob<Fixture>("./methodsRuns/*.json", { eager: true, import: "default" });
const runs = Object.entries(FIXTURES).map(([path, f]) => ({ name: path.replace(/^.*\/|\.json$/g, ""), ...f }));

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const base = (p: string) => p.split("/").pop() ?? p;
const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

/** The conditions and their n (primary stacks measured), from the record alone. */
function expectedConditions(run: (typeof runs)[number]): [string, number][] {
  const c = run.config;
  const gone = (cond: string, path: string) => run.skipped.some((s) => s.condition === cond && s.file === base(path));
  const groups = arr(obj(c.resolved).groups).map(obj);
  if (groups.length) {
    return groups.map((g) => {
      const name = String(g.name);
      const stacks = arr(g.stacks).map(obj).filter((s) => s.role !== "aux" && !gone(name, String(s.path)));
      return [name, stacks.length];
    });
  }
  // a folder run's record lists files, not conditions (a linked folder's files are recorded at their targets):
  // its per-sample table is the only source of its conditions
  return (run.facts.conditions ?? []).map(([name, n]) => [name, n]);
}

/** Each check returns what is false in `text` for `run`, or nothing. */
const CHECKS: [string, (run: (typeof runs)[number], text: string) => string | null][] = [
  ["writes no raw float, placeholder or JSON", (_, t) => /\d\.\d{5,}|undefined|NaN|\bnull\b|\[object|[{}"]/.exec(t)?.[0] ?? null],
  // r43 design M10: text meant for a manuscript names no file or folder of the user's computer or of the repository
  ["names no path of the user's computer or the repository", (_, t) => /(?:^|[\s(])(?:\/[\w.-]+\/|~\/|[A-Za-z]:\\)|\b(?:Users|home)\/[\w.-]+|\bbenchmarks\/|\bfolder\d+\b/.exec(t)?.[0].trim() ?? null],
  [
    "says pixels, never micrometres, for a run measured in pixels",
    (run, t) => (measuredInPixels(run.config) && /µm|mm²|mm³/.test(t.replace(/\(1 µm per pixel( and per slice)? was assumed\)/, "")) ? "a length in µm" : null),
  ],
  [
    "groups a folder run on the experiment's conditions by them, never by folder",
    (run, t) => {
      if (run.config.tool !== "quant3d" && run.config.tool !== "quant2d") return null;
      const sheet = typeof run.config.conditions === "string";
      if (sheet) return t.includes("as the experiment assigned them") && !/by the folder|by their parent folder/.test(t) ? null : "grouping";
      return t.includes("grouped into conditions by") ? null : "grouping not said";
    },
  ],
  [
    "states each condition's n as measured",
    (run, t) => {
      const expected = expectedConditions(run);
      // no n is stated that the record (or its table) does not give
      if (!expected.length && ["quant3d", "quant2d"].includes(String(run.config.tool))) return /\(n = \d+\)/.test(t) ? "an n it cannot know" : null;
      const missing = expected.filter(([name, n]) => !t.includes(`${name} (n = ${n})`));
      return missing.length ? `n of ${missing.map(([c, n]) => `${c} = ${n}`).join(", ")}` : null;
    },
  ],
  [
    "names the files it could not measure, and counts only those it measured",
    (run, t) => {
      if (!run.skipped.length) return /could not be measured/.test(t) ? "a skipped file it did not skip" : null;
      if (!t.includes("could not be measured")) return "skipped files not said";
      const files = arr(obj(run.config.files_read).files);
      if (files.length && !t.includes(` on ${files.length - run.skipped.length} `)) return "the measured count";
      return null;
    },
  ],
  [
    "says the stacks left out before the run",
    (run, t) => ((run.facts.leftOut?.length ?? 0) > 0 && !t.includes("left out of the analysis before it ran") ? "left-out stacks not said" : null),
  ],
  [
    "counts the right-censored λ",
    (run, t) => {
      const n = run.facts.censored;
      if (n === null || n === undefined) return null;
      if (n === 0) return t.includes("none was right-censored") ? null : "no censoring not said";
      return t.includes(`λ was right-censored in ${(WORDS[n] ?? String(n)).toLowerCase()} ${n === 1 ? "stack" : "stacks"}`) ? null : `${n} censored not said`;
    },
  ],
  [
    "names how Live/Dead channels were chosen truly",
    (run, t) => {
      if (run.config.tool !== "viability") return null;
      if (/dye names?\b(?! in)/.test(t.split("(")[1] ?? "")) return "dye names";
      const flags = arr(run.config.channel_flags);
      if (!flags.length) return t.includes("identified by their channel names") || /live channel \S+, dead channel \S+\)/.test(t) ? null : "choice";
      return t.includes("taken by position") ? null : "position not said";
    },
  ],
  [
    "says whether conditions shared one set of blanks or each had its own",
    (run, t) => {
      if (run.config.tool !== "depth") return null;
      const sets = arr(obj(run.config.resolved).groups)
        .map(obj)
        .filter((g) => g.background)
        .map((g) => JSON.stringify(arr(g.background).length ? [...arr(g.background)].sort() : [g.background]));
      if (sets.length < 2) return null;
      const shared = new Set(sets).size === 1;
      if (shared) return t.includes("the same") && !t.includes("each condition's own") ? null : "shared blanks said as own";
      return t.includes("each condition's own") ? null : "own blanks not said";
    },
  ],
  ["says a blank that did not reach the stack's depth", (run, t) => (arr(run.config.blank_shorter_than_stacks).length && !t.includes("did not reach") ? "short blank" : null)],
  [
    "states a folder run's segmentation settings and the measures it switched on",
    (run, t) => {
      const c = run.config;
      if (c.tool !== "quant3d" && c.tool !== "quant2d") return null;
      const wrong = [
        typeof c.threshold === "string" && !t.toLowerCase().includes(`${c.threshold} thresholding`) ? "threshold" : "",
        typeof c.min_size === "number" && !t.includes(`smaller than ${c.min_size} `) ? "min size" : "",
        typeof c.sigma === "number" && c.sigma > 0 && !t.includes(`σ = ${c.sigma} px`) ? "sigma" : "",
        typeof c.sigma === "number" && c.sigma === 0 && t.includes("smoothed") ? "smoothing that was off" : "",
        c.count_objects === true && !t.includes("Objects were counted") ? "objects" : "",
        c.densities === true && !/per (mm|10)/.test(t.split("Also measured")[1] ?? "") ? "densities" : "",
        c.object_spacing === true && !t.includes("nearest neighbour") ? "spacing" : "",
        typeof c.downsample_xy === "number" && c.downsample_xy > 1 && !t.includes(`${c.downsample_xy} × ${c.downsample_xy} pixels`) ? "pooling" : "",
      ].filter(Boolean);
      return wrong.length ? wrong.join(", ") : null;
    },
  ],
  [
    "describes a table or stack command as what it did, never as images analysed",
    (run, t) => {
      const tool = String(run.config.tool);
      if (["depth", "viability", "domains", "quant3d", "quant2d"].includes(tool)) return null;
      if (t.startsWith("Images were analysed")) return "images analysed";
      const input = run.config.table ?? run.config.pred ?? run.config.stack;
      return typeof input === "string" && !t.includes(`“${base(input)}”`) ? "its input not named" : null;
    },
  ],
];

describe("every run's Methods paragraph is true for the run", () => {
  it("has a fixture of every run kind", () => {
    const tools = new Set(runs.map((r) => r.config.tool));
    for (const tool of ["depth", "viability", "domains", "quant3d", "quant2d", "stats", "agreement", "validate", "power", "join", "figure", "project"]) expect(tools).toContain(tool);
    expect(runs.some((r) => typeof r.config.conditions === "string")).toBe(true);
    expect(runs.some((r) => r.skipped.length > 0)).toBe(true);
    expect(runs.some((r) => (r.facts.leftOut?.length ?? 0) > 0)).toBe(true);
    expect(runs.some((r) => measuredInPixels(r.config))).toBe(true);
  });

  for (const run of runs) {
    it(run.name, () => {
      const text = methodsParagraph(run.config, undefined, null, run.skipped, run.facts);
      expect(text.length).toBeGreaterThan(0);
      const failed = CHECKS.flatMap(([what, check]) => {
        const wrong = check(run, text);
        return wrong ? [`${what}: ${wrong}`] : [];
      });
      expect(failed, text).toEqual([]);
      // the record's own facts are never shown as settings
      const settings = readRecord(run.config)!.settings;
      expect(settings.filter((s) => ["notes", "failures"].includes(s.key) || /^[[{]/.test(s.value))).toEqual([]);
      if (typeof run.config.conditions === "string") expect(settings.some((s) => s.key === "condition_from")).toBe(false);
    });
  }

  it("records the files a run could not measure, and Methods reads them when failures.csv is not given", () => {
    const run = runs.find((r) => r.name === "depth-failures")!;
    expect(arr(run.config.failures).length).toBe(run.skipped.length);
    expect(methodsParagraph(run.config)).toBe(methodsParagraph(run.config, undefined, null, run.skipped));
  });

  it("keeps list items apart when they hold commas or an 'and' of their own (cycle lib #3)", () => {
    const text = (name: string) => methodsParagraph(runs.find((r) => r.name === name)!.config);
    expect(text("stats-pairs")).toContain("correction across every measure and pair; and Welch's t-tests");
    expect(text("quant3d-sheet")).toContain("skeleton length and branching, and coverage uniformity");
  });
});

describe("an Explore preview's Methods paragraph is true for the preview", () => {
  const viability = { id: "viability", input: "manifest", previewable: true, params: [], uses_blank: false } as unknown as Analysis;
  const depth = { id: "depth", input: "manifest", previewable: true, params: [], uses_blank: true } as unknown as Analysis;
  const warning = (role: string, index: number, names: string) => `no channel name identifies the ${role} channel among [${names}]; using channel ${index} by position. Set ${role}_channel in the manifest if that is wrong.`;
  const result = (kind: string, warnings: string[]) => ({ kind, out: { warnings, summary: {}, scale: 1 } }) as never;

  it("says which Live/Dead channel was taken by position, never that dye names identified it", () => {
    const record = analyzeRecord(viability, {}, { channelNames: ["C1", "C2"], blank: null, version: null, result: result("viability", [warning("live", 0, "'C1', 'C2'"), warning("dead", 1, "'C1', 'C2'")]) });
    const text = methodsParagraph(record);
    expect(text).toContain("(live and dead channels taken by position (live: channel 1; dead: channel 2), as no channel name showed a live or dead dye)");
    expect(text).not.toMatch(/identified by|dye names/);
    // only the live one by position: the dead one by its channel name
    const one = methodsParagraph(analyzeRecord(viability, {}, { channelNames: ["Hoechst", "PI"], blank: null, version: null, result: result("viability", [warning("live", 0, "'Hoechst', 'PI'")]) }));
    expect(one).toContain("live channel taken by position (channel 1, named “Hoechst”), as no channel name showed a live dye, dead channel identified by its channel name");
    // a stand-in the interface gave a channel with no name of its own is no name: never "channel 1, named “Channel 1”"
    const standIn = methodsParagraph(analyzeRecord(viability, {}, { channelNames: ["Channel 1", "Channel 2"], blank: null, version: null, result: result("viability", [warning("live", 0, "'Channel 1', 'Channel 2'"), warning("dead", 1, "'Channel 1', 'Channel 2'")]) }));
    expect(standIn).toContain("(live: channel 1; dead: channel 2)");
    expect(methodsParagraph(analyzeRecord(viability, {}, { channelNames: ["Calcein", "PI"], blank: null, version: null, result: result("viability", []) }))).toContain("identified by their channel names");
  });

  it("says pixels for a stack that records no pixel size", () => {
    const record = analyzeRecord(depth, {}, { channelNames: [], blank: null, version: null, result: null, uncalibrated: "/d/A/s1.tif" });
    const text = methodsParagraph({ ...record, resolved: { ...obj(record.resolved), auc_windows_um: [[0, 4], "full"] } });
    expect(text).toContain("0–4 px and full depth");
    expect(text).toContain("One file recorded no pixel size");
    expect(text.replace("(1 µm per pixel was assumed)", "")).not.toContain("µm");
  });
});
