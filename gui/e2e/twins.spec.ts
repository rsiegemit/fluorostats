// A measure with the very values of one before it in every sample is the same test: the run tests the first only, and
// the board, the Tables and Methods say the other was not tested, naming the first (r15 correctness N4). In the
// three-condition fixture folder, the Euler number of every stack equals its count of separate pieces. The run's
// tables are byte for byte those of the same command run from the command line.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dataRoot, expect, login, runJob, showView, test } from "./fixtures";
import { E2E_BASE } from "./env";

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(here, "..", "..", "src");
const TABLES = ["plots/pvalues.csv", "plots/omnibus.csv", "per_file.csv"];

test.describe.configure({ mode: "default" });

let jobId = "";
let outputDir = "";
test.beforeAll(async () => {
  test.setTimeout(150_000);
  // a file that is not an image makes the command exit with an error after writing every result
  const job = await runJob({ kind: "quant3d", label: `E2E twins ${Date.now()}`, input_dir: path.join(dataRoot(), "quant"), params: {} });
  expect(job.status).toBe("failed");
  jobId = job.id;
  outputDir = job.output_dir;
});

test("the run tests a twin once, and its tables are the command line's, byte for byte", () => {
  test.setTimeout(150_000);
  const omnibus = readFileSync(path.join(outputDir, "plots", "omnibus.csv"), "utf8");
  const euler = omnibus.split("\n").find((l) => l.startsWith("euler_number,"))!;
  expect(euler).toContain(",same values as n_components,n_components");
  expect(omnibus).not.toMatch(/across 8 measures/);
  const cli = mkdtempSync(path.join(E2E_BASE, "cli-twins-"));
  const python = process.env.FLUOROSTATS_PYTHON ?? "python3";
  try {
    execFileSync(python, ["-m", "fluorostats", "quant3d", "--input", path.join(dataRoot(), "quant"), "--output", cli], { env: { ...process.env, PYTHONPATH: SRC }, stdio: "pipe" });
  } catch {
    // the file that is not an image: an error exit after every result is written, as the run's
  }
  for (const table of TABLES) expect(readFileSync(path.join(cli, table)), table).toEqual(readFileSync(path.join(outputDir, table)));
});

test("the board, the Tables and Methods say the twin was not tested, naming the measure tested in its place", async ({ page }) => {
  await login(page, `/results?job=${jobId}`);
  const nav = page.getByRole("navigation", { name: "Results" });
  const twin = nav.getByRole("button", { name: /^Euler number.*Same as Separate pieces/ });
  // on the board, or folded under "N more measures"
  if (!(await twin.count())) await nav.getByRole("button", { name: /^\d+ more measures?$/ }).click();
  await expect(twin).toBeVisible();
  await expect(nav.getByRole("button", { name: /^Separate pieces.*Same as/ })).toHaveCount(0);

  const panel = page.getByRole("region", { name: "Run" }).getByRole("tabpanel");
  await showView(page, "Tests");
  await expect(panel.getByRole("heading", { name: "Every test in this run" })).toBeVisible();
  await expect(panel.getByRole("cell", { name: /^not tested: the same values as number of separate pieces in every sample, which is tested in its place$/ }).first()).toBeVisible();

  await page.getByRole("tablist", { name: "Result views" }).getByRole("tab", { name: /^Record/ }).click();
  // its one tied pair (all values tied in both) keeps that reason too
  await expect(panel.getByText(/Euler number was not tested \([^)]*the same values as number of separate pieces in every sample, which is tested in its place[^)]*\)\./)).toBeVisible();
  await expect(panel.getByText(/Not tested across all conditions: Euler number \(the same values as number of separate pieces in every sample, which is tested in its place\)/)).toBeVisible();
});
