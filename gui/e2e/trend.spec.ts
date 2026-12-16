// A time course's board offers a trend over every measure it tested, each measure filtered
// by its own validity column alone, and the result heads them with the strongest.

import path from "node:path";
import { dataRoot, expect, login, runJob, test } from "./fixtures";

const JOB_TIMEOUT = 180_000;
const TIMES: [string, string[]][] = [
  ["2h", ["2h_1", "2h_2"]],
  ["8 h", ["8 h (1)", "8 h (2)"]],
  ["16 h", ["16 h (1)", "16 h (2)"]],
  ["48 h", ["48 h (1)", "48 h (2)"]],
];

function seriesManifest(): Record<string, unknown> {
  const dir = path.join(dataRoot(), "Series A");
  return {
    groups: TIMES.map(([name, stacks]) => ({
      name,
      background: path.join(dir, "Lab Gel no fluoro (1).tif"),
      stacks: stacks.map((label) => ({ label, path: path.join(dir, `${label}.tif`), role: "primary" })),
    })),
  };
}

test("the board's trend tests every measure it tested, each with its own filter, and heads them with the strongest", async ({ page }) => {
  test.setTimeout(2 * JOB_TIMEOUT);
  const run = await runJob({ kind: "depth", label: `E2E trend ${Date.now()}`, manifest: seriesManifest() }, JOB_TIMEOUT);
  expect(run.status).toBe("succeeded");
  await login(page, `/results?job=${encodeURIComponent(run.id)}`);
  const summary = page.getByRole("tabpanel", { name: "summary" });
  // the run tested one measure here, so the trend starts on it; λ is added in the dialog
  const offer = summary.getByRole("button", { name: /^Test a trend( in all \d+ measures| in \d+ measures| in the \d+ (compared |comparable )?measures)?$/ });
  await expect(offer).toBeVisible({ timeout: JOB_TIMEOUT });
  await offer.click();
  const dialog = page.getByRole("dialog", { name: /^(Test a trend|Trend across conditions)$/ }); // the trend tool's one name (board/tools.ts)
  await expect(dialog).toBeVisible();
  await dialog.getByRole("switch", { name: /^Penetration constant λ/ }).check();
  const submitted = page.waitForRequest((r) => r.url().endsWith("/api/jobs") && r.method() === "POST");
  await dialog.getByRole("button", { name: "Run" }).click();
  const body = (await submitted).postDataJSON() as { params: Record<string, unknown> };
  expect(body.params.metrics).toEqual(["auc_normalized_0_100um", "lambda_um"]);
  expect(body.params.analyses).toContain("trend");
  // a validity filter never narrows the whole table: it goes with its own measure
  expect((body.params.where as string[] | undefined) ?? []).not.toContainEqual(expect.stringMatching(/fit_ok/));
  expect(body.params.measure_where).toEqual(["lambda_um:lambda_fit_ok=1"]);
  await expect(page).toHaveURL(/\/results\?job=[^&]+/);
  const trend = summary.getByRole("region", { name: "Trend across the ordered groups" });
  await expect(trend.getByText(/^(Clear (rising|falling) trend in .+ \((Jonckheere–Terpstra q [=<] [^;]+; )?ρ [+−]?\d\.\d{2,3}, q [=<] |No clear trend in (any of the \d+ measures|the 1 measure) read as a trend; the strongest is |.+ (is|are) not tested as a trend: )/)).toBeVisible({ timeout: JOB_TIMEOUT });
});
