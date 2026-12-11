import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import type { Job } from "@/api/types";
import { JobToasts } from "./JobToasts";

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
    const region = screen.getByRole("status");
    expect(region).toHaveTextContent(/^Gel B failed/);
    expect(within(region).queryByText(/Gel A/)).toBeNull();
    // the error is read with it, and shown in full on hover
    expect(within(region).getByText("Gel B").closest("p")).toHaveAttribute("title", "Gel B failed: No stack could be read");
    expect(within(region).getByText(/No stack could be read/)).toHaveClass("visually-hidden");
  });
});
