// Small text keeps 4.5:1 (WCAG 1.4.3). tokens.css keeps --ink-3 (3.7:1) for 15 px and up or
// non-essential marks, so no rule may set it on the 11 or 12 px type (r13 a11y M1); and the
// inks that small text does take clear 4.5:1 on every surface text sits on.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");
const tokens = readFileSync(join(SRC, "styles", "tokens.css"), "utf8");

function sheets(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? sheets(p) : e.name.endsWith(".css") ? [p] : [];
  });
}

function hex(name: string): string {
  const m = new RegExp(`--${name}:\\s*(#[0-9a-f]{6})\\b`, "i").exec(tokens);
  if (!m) throw new Error(`--${name} is not a six-digit colour in tokens.css`);
  return m[1]!;
}

function luminance(colour: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(colour.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe("small text contrast", () => {
  it("no rule sets --ink-3 on the 11 or 12 px type", () => {
    const found = sheets(SRC).flatMap((p) => {
      const css = readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
      return [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)]
        .filter(([, , body]) => /(^|[^-])color:\s*var\(--ink-3\)/.test(body!) && /font-size:\s*var\(--text-(sm|xs)\)/.test(body!))
        .map((m) => `${relative(SRC, p)}:${css.slice(0, m.index! + m[1]!.length).split("\n").length}  ${m[1]!.trim()}`);
    });
    expect(found).toEqual([]);
  });

  it.each(["ink", "ink-2"])("--%s clears 4.5:1 on every surface text sits on", (ink) => {
    for (const surface of ["sunk", "chrome", "bg", "paper", "raise", "tooltip"]) {
      expect(ratio(hex(ink), hex(surface)), `--${ink} on --${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
