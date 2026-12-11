// Several methods ranked against one reference: the ranking leads the result, its table fits
// the window, and each method has one name in the title, the sentence, the chart and the table.

import { realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { E2E_BASE } from "./env";
import { expect, login, runJob, test } from "./fixtures";

const JOB_TIMEOUT = 120_000;

function rankingTable(): string {
  const rows = ["sample,manual_GT,tool_a,tool_b,tool_c"];
  for (let i = 0; i < 12; i++) {
    const truth = 0.05 + 0.02 * i;
    rows.push([`s${i + 1}`, truth, truth + 0.01 * ((i % 3) - 1), truth * 1.2, truth + 0.05].map((v) => (typeof v === "number" ? v.toFixed(4) : v)).join(","));
  }
  // in the work folder (readable too), so no data folder listing changes under the other specs
  const file = path.join(realpathSync(path.join(E2E_BASE, "work")), `ranking ${Date.now()}.csv`);
  writeFileSync(file, `${rows.join("\n")}\n`);
  return file;
}

test("the ranking leads the agreement result, fits the window, and names each method once", async ({ page }) => {
  test.setTimeout(2 * JOB_TIMEOUT);
  const params = { method_a: "tool_a", method_b: "manual_GT", also: ["tool_b", "tool_c"] };
  const job = await runJob({ kind: "agreement", label: `E2E ranking ${Date.now()}`, input_file: rankingTable(), params }, JOB_TIMEOUT);
  expect(job.status).toBe("succeeded");
  await login(page, `/results?job=${encodeURIComponent(job.id)}`);
  const summary = page.getByRole("tabpanel", { name: "summary" });
  const ranking = summary.getByRole("region", { name: "Methods ranked against the reference" });
  await expect(ranking.getByRole("heading", { name: "Methods ranked against Manual GT" })).toBeVisible({ timeout: JOB_TIMEOUT });
  // first on the page, above the pairwise agreement
  const [rankTop, pairTop] = await Promise.all([ranking.boundingBox(), summary.getByRole("region", { name: "Agree with another measure" }).boundingBox()]);
  expect(rankTop!.y).toBeLessThan(pairTop!.y);
  await expect(ranking.getByText(/^Closest to manual GT: Tool a \(mean absolute error 0\.\d+\)/)).toBeVisible();
  const table = ranking.getByRole("table");
  await expect(table.getByRole("cell", { name: "Tool a", exact: true })).toBeVisible();
  await expect(table).not.toContainText("tool_a");
  // nothing clipped at 1440
  const scroll = table.locator("xpath=..");
  const [sw, cw] = await scroll.evaluate((el) => [el.scrollWidth, el.clientWidth]);
  expect(sw).toBeLessThanOrEqual(cw);
});
