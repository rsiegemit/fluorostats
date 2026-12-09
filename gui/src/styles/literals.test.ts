// Nothing hardcoded: colours, stacking, spacing and breakpoints come from tokens.css.
// This check runs with the unit tests, so a literal that slips into a stylesheet or a
// component fails the gates rather than drifting from the tokens.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");
const TOKENS = join(SRC, "styles", "tokens.css");

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? files(p, ext) : ext.test(e.name) ? [p] : [];
  });
}

/** Every `file:line  text` of `files` whose (comment-free) line matches `bad`; a line saying
    "token-exempt" (a value read from old files, not drawn) is allowed. */
function offenders(paths: string[], bad: RegExp): string[] {
  return paths.flatMap((p) =>
    readFileSync(p, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
      .split("\n")
      .flatMap((line, i) => (bad.test(line.replace(/\/\/.*$/, "")) && !line.includes("token-exempt") ? [`${relative(SRC, p)}:${i + 1}  ${line.trim()}`] : [])),
  );
}

const stylesheets = files(SRC, /\.css$/).filter((p) => p !== TOKENS);
const code = files(SRC, /\.tsx?$/).filter((p) => !/\.test\.tsx?$/.test(p) && !p.endsWith("test-setup.ts"));

/** The breakpoints tokens.css lists (a media query cannot read a variable). */
const BREAKPOINTS = new Set([...readFileSync(TOKENS, "utf8").matchAll(/^\s+(\d+px)\s{2,}/gm)].map((m) => m[1]));

describe("stylesheets use the tokens", () => {
  it("write no colour literal outside tokens.css", () => {
    expect(offenders(stylesheets, /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?)\(/i)).toEqual([]);
  });
  it("stack with the z-index scale only", () => {
    expect(offenders(stylesheets, /z-index:\s*-?\d/)).toEqual([]);
  });
  it("space on the 4/8 grid through the space tokens (0 and 1 px hairlines aside)", () => {
    expect(offenders(stylesheets, /^\s*(padding|margin|gap|row-gap|column-gap)(-[a-z-]+)?\s*:[^;]*(?<![\w.-])-?([2-9]|\d{2,})px/)).toEqual([]);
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

describe("code reads colours from the tokens", () => {
  it("writes no hex or rgb colour in a string", () => {
    expect(offenders(code, /["'`]#[0-9a-f]{3,8}["'`]|["'`]rgba?\(/i)).toEqual([]);
  });
});
