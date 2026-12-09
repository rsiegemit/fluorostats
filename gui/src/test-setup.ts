import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// jsdom does not cascade stylesheet custom properties, so the tokens' first :root block is set
// inline on the document: code under test reads the same values the app does, never a copy.
const tokens = readFileSync(join(process.cwd(), "src/styles/tokens.css"), "utf8");
const rootBlock = (/:root\s*\{([^}]*)\}/.exec(tokens)?.[1] ?? "").replace(/\/\*[\s\S]*?\*\//g, "");
for (const [, name, value] of rootBlock.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) document.documentElement.style.setProperty(name!, value!.trim());
