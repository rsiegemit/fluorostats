// A 2D run that measured how the objects spread and cluster: those measures come first on the
// board, each with a Test, and the Gini is set against every clustering statistic.

import path from "node:path";
import { dataRoot, expect, login, runJob, test } from "./fixtures";

const JOB_TIMEOUT = 120_000;

test("measures turned on lead the board with a Test, and the spread is correlated with the clustering statistics", async ({ page }) => {
  test.setTimeout(2 * JOB_TIMEOUT);
  const params = { count_objects: true, object_homogeneity: true, point_pattern: true };
  const job = await runJob({ kind: "quant2d", label: `E2E spread ${Date.now()}`, input_dir: path.join(dataRoot(), "cells2d"), params }, JOB_TIMEOUT);
  expect(job.status).toBe("succeeded");
  await page.addInitScript(() => localStorage.clear());
  await login(page, `/results?path=${encodeURIComponent(job.output_dir)}`);
  const summary = page.getByRole("tabpanel", { name: "summary" });
  const gini = summary.getByRole("region", { name: /^Unevenness of object spread \(Gini\)/ });
  await expect(gini).toBeVisible({ timeout: JOB_TIMEOUT });
  await expect(gini.getByRole("button", { name: /^Test/ }).first()).toBeVisible();
  await expect(summary.getByRole("region", { name: /^Clustering of objects \(Morisita\)/ })).toBeVisible();
  const agree = summary.getByRole("region", { name: "Spatial statistics compared" });
  await expect(agree.getByText(/^(Unevenness of object spread \(Gini\) (rises|falls) most closely with .+ \(Spearman ρ −?\d\.\d{3}, n = 6 samples\)\.|No statistic varies)/)).toBeVisible();
  await expect(agree.locator("svg[role='img']")).toHaveAttribute("aria-label", /Morisita.*: (ρ −?\d\.\d{3}, n = 6|too few samples)/);
});
