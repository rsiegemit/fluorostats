import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { Job, Run } from "@/api/types";
import { exportName, inRun, RunSaveName, shownRunTitle, useRunSaveName, zipName } from "./runSaveName";

const kindLabel = (kind: string) => (kind === "stats" ? "Compare groups" : "Dye penetration with depth");
// a run kept in the app's runs folder: every one's folder is "…/jobs/<id>/output"
const job = (over: Partial<Job>): Job => ({
  id: "j1",
  kind: "depth",
  label: "Gel run, 2026-12-08",
  status: "succeeded",
  created: 0,
  started: 0,
  finished: 1,
  returncode: 0,
  output_dir: "/app/jobs/j1/output",
  total: 4,
  done: 4,
  error: null,
  ...over,
});

describe("the name a run's saves carry (r14 desktop X18)", () => {
  it("is the run's shown title, never its folder's name", () => {
    const title = shownRunTitle(job({}), null, "/app/jobs/j1/output", kindLabel);
    expect(title).not.toBe("output");
    expect(title).toBe("Gel run, 2026-12-08");
    expect(zipName(title)).toBe("Gel run, 2026-12-08.zip");
    expect(exportName(title, "Per stack", "auc_per_stack.csv")).toBe("Gel run, 2026-12-08 — Per stack.csv");
  });

  it("names a side run in full, and keeps a title's colon or slash out of the file name", () => {
    const title = shownRunTitle(job({ kind: "stats", label: "Compare groups: A/B" }), null, "/app/jobs/j2/output", kindLabel);
    expect(title).toBe("Compare groups: A/B");
    expect(zipName(title)).toBe("Compare groups- A-B.zip");
    expect(exportName(title, "A/B: ratio", "ratio")).toBe("Compare groups- A-B — A-B- ratio");
  });

  it("takes a folder this app did not run by its record's title, else by the folder's name", () => {
    const run = { config: { resolved: { title: "Gels" } } } as unknown as Run;
    expect(shownRunTitle(null, run, "/w/output", kindLabel)).toBe("Gels");
    expect(shownRunTitle(null, null, "/w/Gel run", kindLabel)).toBe("Gel run");
  });

  it("puts the run's name before a figure's, and leaves a name alone outside a run", () => {
    expect(inRun("Gel run", "Normalised AUC, 0–50 µm.png")).toBe("Gel run — Normalised AUC, 0–50 µm.png");
    expect(inRun("", "Normalised AUC.png")).toBe("Normalised AUC.png");
  });

  it("reaches every save in a run's view, and falls back to the folder outside one", () => {
    const Name = ({ path }: { path?: string }) => <span>{useRunSaveName(path) || "none"}</span>;
    const { unmount } = render(
      <RunSaveName.Provider value="Gel run">
        <Name path="/app/jobs/j1/output" />
      </RunSaveName.Provider>,
    );
    expect(screen.getByText("Gel run")).toBeTruthy();
    unmount();
    render(<Name path="/w/Gel run" />);
    expect(screen.getByText("Gel run")).toBeTruthy();
  });
});
