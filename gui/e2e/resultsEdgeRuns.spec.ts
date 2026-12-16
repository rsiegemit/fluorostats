// Results of runs that are not plain: labels repeated in every condition, a folder (quant) run of the
// three-condition fixture that skips one file that is not an image (the all-pairs tests and the notice of
// skipped files), and an experiment that left stacks out.

import path from "node:path";
import { apiClient, dataRoot, expect, experimentManifest, login, resultPanel, resultTab, runJob, showView, test } from "./fixtures";

test.describe.configure({ mode: "default" });

/** Submit a "Network in 3D" run of the quant fixture folder and wait until it ends; returns its output folder. */
async function runQuantJob(label: string, timeoutMs = 120_000): Promise<string> {
  const api = await apiClient();
  try {
    const res = await api.post("/api/jobs", { data: { kind: "quant3d", label, input_dir: path.join(dataRoot(), "quant"), params: {} } });
    expect(res.status(), await res.text()).toBe(201);
    const { id } = (await res.json()) as { id: string };
    let job = { status: "", output_dir: "" };
    await expect
      .poll(
        async () => {
          job = (await (await api.get(`/api/jobs/${id}`)).json()) as typeof job;
          return ["succeeded", "failed", "cancelled", "interrupted"].includes(job.status);
        },
        { timeout: timeoutMs },
      )
      .toBe(true);
    // A skipped file makes the command exit with an error after writing every result.
    expect(job.status).toBe("failed");
    return job.output_dir;
  } finally {
    await api.dispose();
  }
}

test.describe("a run whose labels repeat in every condition (corr L9.2)", () => {
  let jobId = "";
  test.beforeAll(async () => {
    test.setTimeout(150_000);
    // the fixture experiment with each condition's stacks labelled alike: "sample 1", "sample 2"
    const manifest = experimentManifest() as { groups: { stacks: { label: string }[] }[] };
    const groups = manifest.groups.map((g) => ({ ...g, stacks: g.stacks.map((st, i) => ({ ...st, label: `sample ${i + 1}` })) }));
    const job = await runJob({ kind: "domains", label: `E2E repeated labels ${Date.now()}`, manifest: { ...manifest, groups } }, 150_000);
    expect(job.status).toBe("succeeded");
    jobId = job.id;
  });

  test("a dot opens its own condition's stack in Explore, never another's of the same label", async ({ page }) => {
    await login(page, `/results?job=${jobId}`);
    const share = resultPanel(page).getByRole("region", { name: /Share of material volume/ });
    await share.getByRole("button", { name: /^sample 1, Treated: / }).click();
    await share.getByRole("dialog", { name: "sample 1" }).getByRole("button", { name: "Open in Explore" }).click();
    await expect(page).toHaveURL(/\/$/);
    // Treated's first stack (t1.tif), placed in its folder: never Control's "sample 1" (c1.tif)
    await expect(page.getByRole("heading", { level: 1, name: "t1", exact: true })).toBeVisible();
    await expect(page.getByText(/^Treated · \d+ of \d+$/)).toBeVisible();
  });
});

test.describe("a folder run that skipped a file", () => {
  let outputDir = "";
  test.beforeAll(async () => {
    test.setTimeout(150_000);
    outputDir = await runQuantJob(`E2E quant ${Date.now()}`);
  });

  test.beforeEach(async ({ page }) => {
    await login(page, `/results?path=${encodeURIComponent(outputDir)}`);
    await expect(page.getByRole("region", { name: "Run" }).locator("header")).toContainText("3D network and coverage");
  });

  test("names the skipped file and why, above every view", async ({ page }) => {
    const notice = page.getByRole("region", { name: "Run" }).getByRole("note").filter({ hasText: "Incomplete" });
    await expect(notice).toContainText("Incomplete: 1 file could not be measured");
    const files = notice.getByRole("list", { name: "Files not measured" });
    await expect(files.getByRole("listitem")).toHaveCount(1);
    await expect(files.getByRole("listitem")).toContainText("Treated/broken.tif");
    await expect(files.getByRole("listitem")).toContainText(/TIFF/i);
    await resultTab(page, /^Tables/).click();
    await expect(notice).toBeVisible();
  });

  test("compares every pair of conditions in the comparison table", async ({ page }) => {
    const panel = resultPanel(page);
    await showView(page, "Tests");
    await expect(panel.getByRole("heading", { name: "Every test in this run" })).toBeVisible();
    const tests = panel.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "Conditions" }) });
    await expect(tests.getByRole("columnheader", { name: "Cliff's δ" })).toBeVisible();
    const volume = tests.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Volume fraction", exact: true }) });
    await expect(volume).toHaveCount(3); // Control, Treated and Mixed, two at a time
    for (const pair of [/Control vs Treated|Treated vs Control/, /Control vs Mixed|Mixed vs Control/, /Treated vs Mixed|Mixed vs Treated/]) {
      await expect(volume.filter({ hasText: pair })).toHaveCount(1);
    }
    // what the columns mean is folded under one quiet line
    await panel.getByText("What n, p, q and Cliff's δ mean").click();
    await expect(panel.getByText(/^Every pair of conditions, one row per measure and pair, Mann-Whitney U, two-sided\.$/)).toBeVisible();
  });
});

test("each stack the experiment left out is named on the run with why", async ({ page }) => {
  test.setTimeout(150_000);
  const manifest = experimentManifest() as { groups: { stacks: { path: string }[] }[] };
  const gone = manifest.groups[1]!.stacks.pop()!.path;
  const mine = manifest.groups[0]!.stacks.pop()!.path;
  const why = { [gone]: "no live or dead dye in its channel names", [mine]: "left out by you" };
  const run = await runJob({ kind: "domains", label: `E2E left out why ${Date.now()}`, manifest, left_out: [gone, mine], left_out_why: why });
  expect(run.status).toBe("succeeded");
  await login(page, `/results?job=${run.id}`);
  const note = page.getByRole("region", { name: "Run" }).locator("details").filter({ hasText: "2 stacks left out" });
  await note.locator("summary").click();
  // by whole file name, as the Record names them; a name two stacks shared would keep its folder
  // one a line (r13 walk-4 N7, r15 walk G-1)
  const file = (p: string) => p.split(/[\\/]/).pop()!;
  await expect(note.getByRole("listitem")).toHaveText([`${file(gone)} (no live or dead dye in its channel names)`, `${file(mine)} (left out by you)`]);
});
