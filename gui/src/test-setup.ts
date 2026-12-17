import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach } from "vitest";
import { useOpenGroups } from "./components/openGroups";
import { applyConditionTokens } from "./lib/conditionTokens";

// jsdom does not cascade stylesheet custom properties, so the tokens' first :root block is set
// inline on the document: code under test reads the same values the app does, never a copy.
const tokens = readFileSync(join(process.cwd(), "src/styles/tokens.css"), "utf8");
const rootBlock = (/:root\s*\{([^}]*)\}/.exec(tokens)?.[1] ?? "").replace(/\/\*[\s\S]*?\*\//g, "");
for (const [, name, value] of rootBlock.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) document.documentElement.style.setProperty(name!, value!.trim());
// the condition colours, as the app sets them (src/fluorostats/condition_colors.json)
applyConditionTokens(document.documentElement);

// the settings groups a test opened are not open for the next
afterEach(() => useOpenGroups.setState({ open: [] }));
