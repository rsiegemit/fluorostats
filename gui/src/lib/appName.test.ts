// The app is named in one place (APP_NAME, held to desktop/shell.env): a name written out in a
// sentence would stay behind when the app is renamed, as the desktop app's own name would not.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_NAME } from "./appName";

const SRC = join(process.cwd(), "src");

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? files(p) : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
  });
}

/** `file:line` of every line of code (comments aside) that writes the app's name. */
function named(paths: readonly string[]): string[] {
  return paths.flatMap((p) =>
    readFileSync(p, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
      .split("\n")
      .flatMap((line, i) => (line.replace(/(^|[^:])\/\/.*$/, "$1").includes(APP_NAME) ? [`${relative(SRC, p)}:${i + 1}`] : [])),
  );
}

describe("the app's name", () => {
  it("is written only in appName.ts: every sentence takes APP_NAME", () => {
    const code = files(SRC).filter((p) => !p.endsWith(join("lib", "appName.ts")) && !p.includes(join("src", "test")));
    expect(named(code)).toEqual([]);
  });
});
