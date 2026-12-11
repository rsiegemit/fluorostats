import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import type { Job } from "@/api/types";
import { firstSentence, JobToasts } from "./JobToasts";

vi.mock("./runLabel", () => ({ useRunLabel: () => (j: Job) => ({ title: j.label }) }));

const job = (id: string, label: string, status: Job["status"], error: string | null = null) => ({ id, kind: "domains", status, label, error, created: 0, started: 0, finished: 1, total: 3, done: 3 }) as unknown as Job;

describe("a run's finish notice", () => {
  it("is one line in the top bar's runs area, the newest only, never a card over the workspace", () => {
    const toasts = [
      { key: "a", job: job("a", "Gel A", "succeeded") },
      { key: "b", job: job("b", "Gel B", "failed", "No stack could be read") },
    ];
    render(
      <MemoryRouter>
        <JobToasts toasts={toasts} onDismiss={() => {}} />
      </MemoryRouter>,
    );
    // the status region holds the sentence only, never the buttons: the run's whole name, how it ended and why
    const region = screen.getByRole("status");
    expect(region).toHaveTextContent("Gel B failed: No stack could be read");
    expect(within(region).queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByText(/Gel A/)).toBeNull();
    // shown: how it ended, whole, and the reason's first sentence on a second line; all of it on hover
    const line = screen.getByText("Run failed").closest("p")!;
    expect(line).toHaveAttribute("title", "Gel B failed: No stack could be read");
    expect(within(line).getByText("No stack could be read")).toBeVisible();
    expect(screen.getByRole("button", { name: "See what happened" })).toBeInTheDocument();
  });

  it("never cuts the run's name: the line says how it ended, the name is read and shown on hover", () => {
    const long = "Gel with a very long condition name and a timepoint · Sample 12 of 40";
    render(
      <MemoryRouter>
        <JobToasts toasts={[{ key: "a", job: job("a", long, "succeeded") }]} onDismiss={() => {}} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("status")).toHaveTextContent(`${long} finished.`);
    expect(screen.getByText("Run finished").closest("p")).toHaveAttribute("title", `${long} finished`);
  });

  it("keeps its status region on the page with nothing to say, so the next end is read", () => {
    render(
      <MemoryRouter>
        <JobToasts toasts={[]} onDismiss={() => {}} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("says a long error's first sentence only", () => {
    expect(firstSentence("No stack could be read. Check the folder. Then run again.")).toBe("No stack could be read.");
    expect(firstSentence("  Stopped at 3.5 µm depth  ")).toBe("Stopped at 3.5 µm depth");
  });
});
