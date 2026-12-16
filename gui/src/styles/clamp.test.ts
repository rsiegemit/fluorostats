// A text cut after N lines (line-clamp) is clipped at its padding box, so padding above or below it
// shows part of the next line: the rail's folder name once bled a third line onto the first thumbnail.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = join(__dirname, "..");
const sheets = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? sheets(join(dir, d.name)) : d.name.endsWith(".css") ? [join(dir, d.name)] : []));

describe("a text clamped to a number of lines", () => {
  it("has no vertical padding to show the next line through (space it with margin)", () => {
    const offenders = sheets(SRC).flatMap((path) =>
      [...readFileSync(path, "utf8").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .filter(([, , body]) => /(?<![-\w])line-clamp\s*:/.test(body!) && /^\s*padding(-top|-bottom|-block)?\s*:/m.test(body!))
        .map(([, selector]) => `${relative(SRC, path)} ${selector!.trim()}`),
    );
    expect(offenders).toEqual([]);
  });
});
