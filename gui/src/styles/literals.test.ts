// Nothing hardcoded: colours, stacking, spacing, offsets, type, radii, layout sizes,
// breakpoints, durations and icon sizes come from tokens.css (or, in code, a named
// constant). This check runs with the unit tests, so a literal that slips into a
// stylesheet or a component fails the gates rather than drifting from the tokens.

import { readdirSync, readFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { ANALYSES } from "@/lib/analyses";

const SRC = join(process.cwd(), "src");
const TOKENS = join(SRC, "styles", "tokens.css");

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? files(p, ext) : ext.test(e.name) ? [p] : [];
  });
}

/** Every `file:line  text` of `files` whose (comment-free) line matches `bad`: no escape, every value has its home. */
function offenders(paths: string[], bad: RegExp): string[] {
  return paths.flatMap((p) =>
    readFileSync(p, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
      .split("\n")
      .flatMap((line, i) => (bad.test(line.replace(/\/\/.*$/, "")) ? [`${relative(SRC, p)}:${i + 1}  ${line.trim()}`] : [])),
  );
}

/** The desktop app's splash page: the window's first frame, drawn with a copy of tokens.css (src-tauri/build.rs writes it, so it is not checked). */
const SPLASH = join(process.cwd(), "..", "desktop", "splash");
const splashSheets = files(SPLASH, /\.css$/).filter((p) => basename(p) !== basename(TOKENS));
const stylesheets = [...files(SRC, /\.css$/).filter((p) => p !== TOKENS), ...splashSheets];
const code = files(SRC, /\.tsx?$/).filter((p) => !/\.test\.tsx?$/.test(p) && !p.endsWith("test-setup.ts") && !p.includes(`${join("src", "test")}`));
const tokens = readFileSync(TOKENS, "utf8");

/** The breakpoints tokens.css lists (a media query cannot read a variable). */
const BREAKPOINTS = new Set([...tokens.matchAll(/^\s+(\d+px)\s{2,}/gm)].map((m) => m[1]));

/** The px value of every layout-size token (controls, rows, docks, tiles…): a literal equal to one is that token unnamed. */
const DIMENSIONS = [...tokens.matchAll(/--(control(?:-\w+)?|row(?:-\w+)?|tile|rail-w|popover-w|panel-head-h|tab-h|topbar-h|dock-[\w-]+|hit-min|index-w|narrow-stage-min|card-w|menu-w|key-w|log-max-h|slide-in):\s*(\d+px)/g)].map((m) => m[2]!);

/** A px length of 2 or more (0 and 1 px hairlines aside; a fraction of a pixel counts). */
const PX = String.raw`(?<![\w.-])-?(\d*\.\d+|[2-9]|\d{2,})px`;

describe("stylesheets use the tokens", () => {
  it("include the desktop splash page's", () => {
    expect(splashSheets.map((p) => basename(p))).toEqual(["splash.css"]);
  });
  it("write no colour literal outside tokens.css", () => {
    expect(offenders(stylesheets, /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?)\(/i)).toEqual([]);
  });
  it("name no colour by its keyword (transparent, currentColor and the forced-colours system colours aside)", () => {
    const keyword = /\b(white|black|red|green|blue|gray|grey|yellow|orange|purple|pink|brown|cyan|magenta|silver|navy|teal|maroon|olive|lime|aqua|fuchsia)\b/;
    const colourProp = /^\s*(color|background(-color)?|fill|stroke|border(-[a-z-]+)?|outline(-color)?|box-shadow|text-decoration(-color)?|caret-color|accent-color)\s*:/;
    expect(offenders(stylesheets, new RegExp(colourProp.source + `[^;]*${keyword.source}`))).toEqual([]);
  });
  it("stack with the z-index scale only", () => {
    expect(offenders(stylesheets, /z-index:\s*-?\d/)).toEqual([]);
  });
  it("space on the 4/8 grid through the space tokens (0 and 1 px hairlines aside)", () => {
    expect(offenders(stylesheets, new RegExp(String.raw`^\s*(padding|margin|gap|row-gap|column-gap)(-[a-z-]+)?\s*:[^;]*` + PX))).toEqual([]);
  });
  it("place and scroll-pad with the space tokens too: top, left, inset, scroll-padding", () => {
    expect(offenders(stylesheets, new RegExp(String.raw`^\s*(top|left|right|bottom|inset(-[a-z-]+)?|scroll-(padding|margin)(-[a-z-]+)?)\s*:[^;]*` + PX))).toEqual([]);
  });
  it("set type with the type scale: sizes and line heights are tokens (a figure's em sizes scale with it)", () => {
    const figure = (p: string) => basename(p) === "JournalDots.module.css";
    expect(offenders(stylesheets, /^\s*line-height\s*:\s*[^;v]*\d/)).toEqual([]);
    expect(offenders(stylesheets.filter((p) => !figure(p)), /^\s*font-size\s*:\s*[^;v]*\d/)).toEqual([]);
    expect(offenders(stylesheets.filter(figure), /^\s*font-size\s*:\s*[^;]*\d+(\.\d+)?(px|rem)/)).toEqual([]);
  });
  it("round corners with the radius tokens", () => {
    expect(offenders(stylesheets, /^\s*border(-[a-z-]+)?-radius\s*:[^;]*\d+(px|%)/)).toEqual([]);
  });
  it("write no px length equal to a layout-size token: it is that token unnamed", () => {
    expect(DIMENSIONS.length).toBeGreaterThan(0);
    expect(offenders(stylesheets, new RegExp(String.raw`(?<![\w.-])(${[...new Set(DIMENSIONS)].join("|")})(?!\w)`))).toEqual([]);
  });
  it("animate with the named durations", () => {
    expect(offenders(stylesheets, /^\s*(animation|animation-duration|transition)[^;]*\d+(\.\d+)?m?s\b/)).toEqual([]);
  });
  it("break only at the breakpoints tokens.css lists", () => {
    const widths = stylesheets.flatMap((p) => [...readFileSync(p, "utf8").matchAll(/@media[^{]*?width:\s*(\d+px)/g)].map((m) => m[1]));
    expect(BREAKPOINTS.size).toBeGreaterThan(0);
    expect(widths.filter((w) => !BREAKPOINTS.has(w))).toEqual([]);
  });
});

/** The lucide icons a file imports (and the variables it draws an icon through: `Icon`, `I`). */
const lucideTags = (p: string): string[] => {
  const names = /import \{([^}]*)\} from "lucide-react"/.exec(readFileSync(p, "utf8"))?.[1];
  return names ? [...names.split(",").map((n) => n.trim().split(" as ").pop()!).filter((n) => /^[A-Z]/.test(n)), "Icon", "I"] : [];
};

/** Glyphs drawn in their own fixed viewBox (a spinner, a mark, the chart-kind sketches): their numbers are the drawing, as path data is. */
const ARTWORK = new Set(["Spinner.tsx", "Feedback.tsx"]);

/** The geometry attributes of an SVG element. */
const SVG_ATTR = /\b(r|cx|cy|x|y|x1|x2|y1|y2|width|height|dx|dy)=(\{((?:[^{}]|\{[^{}]*\})*)\}|"([^"]*)")/g;
/** A number in an expression (not part of a name or a longer number). */
const NUMBER = /(?<![\w.])(\d+\.?\d*|\.\d+)(?![\w.])/g;
/** Numbers a chart may write: none, all, a half, and halving (`/ 2`). */
const plain = (expr: string) => [...expr.replace(/\/\s*2(?![\d.])/g, "").matchAll(NUMBER)].every((m) => ["0", "1", "0.5", ".5"].includes(m[1]!));

/** Every `file:line  attribute` of an SVG element (a lowercase tag; components are not SVG) whose geometry writes a bare number. */
function svgOffenders(paths: string[]): string[] {
  return paths.flatMap((p) => {
    const text = readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")).replace(/\/\/[^\n]*/g, "");
    return [...text.matchAll(SVG_ATTR)].flatMap((m) => {
      const tag = /<([A-Za-z][\w.]*)[^<]*$/.exec(text.slice(0, m.index))?.[1] ?? "";
      if (!/^[a-z]/.test(tag)) return [];
      const ok = m[3] !== undefined ? plain(m[3]) : /^(0|1|0\.32em)?$/.test(m[4]!);
      return ok ? [] : [`${relative(SRC, p)}:${text.slice(0, m.index).split("\n").length}  <${tag} ${m[0]}`];
    });
  });
}

describe("code reads values from the tokens or named constants", () => {
  it("writes no hex or rgb colour in a string, whole or inside a longer one", () => {
    expect(offenders(code, /["'`][^"'`\n]*(#[0-9a-f]{3,8}\b|\brgba?\()/i)).toEqual([]);
  });
  it("writes no colour as a number either (three.js takes 0xRRGGBB)", () => {
    expect(offenders(code, /(?<![\w.])0x[0-9a-f]{6}\b/i)).toEqual([]);
  });
  it("writes no px length inside a string (CSS written from code reads the tokens)", () => {
    expect(offenders(code, /["'`][^"'`\n]*(?<![\w.-])\d+(\.\d+)?px\b[^"'`\n]*["'`]/)).toEqual([]);
  });
  it("rounds to significant figures by SIG_FIGS and sig3 alone (lib/format.ts), never toPrecision(3) written out (r14 hc R7)", () => {
    expect(offenders(code, /\.toPrecision\(\s*3\s*\)/)).toEqual([]);
  });
  it("joins a trend's order by ORDER_SEP alone (lib/trendOrder.ts) (r14 hc R8)", () => {
    expect(offenders(code, /["'`] < ["'`]/).filter((o) => !o.startsWith(join("lib", "trendOrder.ts")))).toEqual([]);
  });
  it("gives no inline style a bare number of 2 or more", () => {
    expect(offenders(code, /style=\{\{[^}]*:\s*-?([2-9]|\d{2,})(?![\w%.])/)).toEqual([]);
  });
  it("times nothing with a bare number: a delay, a poll or a clock tick is a named constant", () => {
    const delay = /\b(setTimeout|setInterval)\(.*,\s*[1-9][\d_]*\s*\)/;
    const query = /\b(refetchInterval|gcTime|staleTime)\s*:[^,}]*?(?<![\w.])[1-9][\d_]*(?![\w.])/;
    const clock = /\buseNow\(\s*[1-9]/;
    expect(offenders(code, new RegExp(`${delay.source}|${query.source}|${clock.source}`))).toEqual([]);
  });
  it("sizes every icon from the icon scale (components/icon.ts)", () => {
    const bad = code.flatMap((p) => {
      const tags = lucideTags(p);
      return tags.length ? offenders([p], new RegExp(String.raw`<(${tags.join("|")})\b[^>]*\b(size|strokeWidth)=\{[\d.]`)) : [];
    });
    expect(bad).toEqual([]);
  });
  it("draws charts from named geometry: no SVG attribute holds a bare number but 0, 1, a half or a halving", () => {
    expect(svgOffenders(code.filter((p) => p.endsWith(".tsx") && !ARTWORK.has(basename(p))))).toEqual([]);
  });
  it("sizes icon-like wrappers and thumbnails by name too (an icon-scale size, a layout token), never a bare number", () => {
    expect(offenders(code, /<(\w*(Icon|Mark|Spinner|Ring)|Thumb)\b[^>]*\bsize=\{[\d.]/)).toEqual([]);
    // nor a bare number as the component's own default size
    expect(offenders(code, /function (\w*(Icon|Mark|Spinner|Ring)|Thumb)\b[^(]*\(\{[^}]*\bsize\s*=\s*[\d.]/)).toEqual([]);
  });
  it("sizes every loading placeholder from PLACEHOLDER (results/chartMargins.ts), never a bare number", () => {
    expect(offenders(code, /<Skeleton\b[^>]*\b(height|width)=\{[\d.]/)).toEqual([]);
  });
});

/** Code but the one file that holds a value. */
const except = (file: string) => code.filter((p) => relative(SRC, p) !== file);

describe("words and levels have one home", () => {
  it("writes the interval level and the significance level only in lib/copy.ts (held to stats.py by tests/test_literals.py)", () => {
    expect(offenders(except(join("lib", "copy.ts")), /\b95 ?%|(<|&lt;|≥|>=|≤)\s*0\.05\b/)).toEqual([]);
  });
  it("says how a dataset is laid out only through lib/copy.ts's DATASET_LAYOUT (hardcoded r13 N6)", () => {
    expect(offenders(except(join("lib", "copy.ts")), /(sub-?folder|folder) per condition|named by condition \(/i)).toEqual([]);
  });
  it("names the app only through lib/appName.ts", () => {
    expect(offenders(except(join("lib", "appName.ts")), /FluoroStats/)).toEqual([]);
  });
  it("writes no user string of 25 characters or more in two files: it is written once and shared (lib/copy.ts)", () => {
    // a string literal with no interpolation, or a JSX text, that reads as words
    const STRING = /"((?:[^"\\\n]|\\.){25,})"|'((?:[^'\\\n]|\\.){25,})'|`((?:[^`\\$\n]|\\.){25,})`|>([^<>{}\n]{25,})</g;
    const where = new Map<string, Set<string>>();
    for (const p of code) {
      const text = readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      for (const m of text.matchAll(STRING)) {
        const s = (m[1] ?? m[2] ?? m[3] ?? m[4])!.trim();
        if (s.length < 25 || !/[a-z]{3,} [a-z]{2,}/i.test(s)) continue;
        where.set(s, (where.get(s) ?? new Set()).add(relative(SRC, p)));
      }
    }
    expect(where.size).toBeGreaterThan(0);
    expect([...where].filter(([, files]) => files.size > 1).map(([s, files]) => `${s}  (${[...files].join(", ")})`)).toEqual([]);
  });
  it("branches on no analysis by its id: what an analysis does is a catalog flag (lib/analyses.ts holds the ids)", () => {
    // hardcoded H-K6 / r12 M1: `analysis === "depth"` decides what only the catalog should
    const ids = Object.keys(ANALYSES).join("|");
    const branch = new RegExp(`(analysis|command|kind|tool|\\.id)\\)?\\s*[!=]==?\\s*["'](${ids})["']|["'](${ids})["']\\s*[!=]==?\\s*\\w*(analysis|command|kind|tool)`);
    expect(ids.split("|").length).toBeGreaterThan(2);
    expect(offenders(except(join("lib", "analyses.ts")), branch)).toEqual([]);
    expect(branch.test(`if (run.analysis === "${Object.keys(ANALYSES)[0]}") {`)).toBe(true);
  });
  it("writes an analysis id only where a view is of that one analysis (hardcoded r12 M1)", () => {
    const ids = Object.keys(ANALYSES).join("|");
    const literal = new RegExp(`["'\`](${ids})["'\`]`);
    const allowed = new Set([...ID_HOMES, ...ID_VIEWS].map((f) => join(...f.split("/"))));
    const found = offenders(
      code.filter((p) => !allowed.has(relative(SRC, p))),
      literal,
    );
    expect(found).toEqual([]);
    // every allowed file still exists and still names an id: a stale entry would let a new literal slip by under its name
    expect([...allowed].filter((f) => !code.includes(join(SRC, f)))).toEqual([]);
    expect(ID_VIEWS.filter((f) => !literal.test(readFileSync(join(SRC, ...f.split("/")), "utf8")))).toEqual([]);
  });
});

/** Where the analysis ids live: the catalog's mirror and its type. */
const ID_HOMES = ["lib/analyses.ts", "api/analysisTypes.ts"];
/** Views of one analysis that name it to read its measures' words (`metricInfo(column, id)`), or use a word that is
    also an id as a key of their own ("depth" as an axis or a sort key, "viability" as a view). */
const ID_VIEWS = [
  "features/analyze/Results.tsx",
  "features/analyze/labels.ts",
  "features/analyze/SurfaceHint.tsx",
  "features/analyze/StructureColumns.tsx",
  "features/results/ViabilitySections.tsx",
  "features/results/SummaryTab.tsx",
  "features/results/ProfileChart.tsx",
  "features/results/spheroidModel.ts",
];

describe("layout numbers in code are named (r15 hardcoded G10)", () => {
  it("names the caption slack and the rail's separator length", () => {
    const read = (p: string) => readFileSync(join(SRC, p), "utf8");
    expect(read("features/experiment/tileCaptions.ts")).not.toMatch(/sample\.length\)\) \+ \d/);
    expect(read("features/results/RunsRail.tsx")).not.toMatch(/dot \+ \d/);
  });
});

describe("an English list is joined in one place (r15 hardcoded G7)", () => {
  it("leaves the join of all but the last item to format.ts listed", () => {
    const own = code.filter((p) => !p.endsWith(join("lib", "format.ts")));
    expect(offenders(own, /slice\(0, -1\)\.join\(", "\)/)).toEqual([]);
  });
});
