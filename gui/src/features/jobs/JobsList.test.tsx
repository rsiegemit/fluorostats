import { fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import type { Job } from "@/api/types";
import { JobsList } from "./JobsList";

vi.mock("./runLabel", async (orig) => ({ ...(await orig<typeof import("./runLabel")>()), useRunLabel: () => (j: Job) => ({ title: j.label, detail: "" }), useJobNoun: () => () => "stack" }));

const job = (id: string, kind: string, label: string, parent: string | null = null) =>
  ({ id, kind, label, parent, status: "succeeded", created: 0, started: 0, finished: 1, returncode: 0, output_dir: `/o/${id}`, total: 3, done: 3, error: null }) as unknown as Job;

describe("the Runs list", () => {
  it("lists a run's side analyses under it, each opening its own results", () => {
    const run = job("r", "depth", "Gel study");
    const trend = job("t", "stats", "Trend across conditions", "r");
    const plan = job("p", "power", "Plan sample size", "r");
    const onOpen = vi.fn();
    render(<JobsList jobs={[run, job("q", "quant3d", "Other run")]} all={[plan, trend, run, job("q", "quant3d", "Other run")]} loading={false} failed={false} now={2} cancelling={{}} cancelError={null} onCancel={() => {}} onOpen={onOpen} />);
    const group = screen.getByRole("button", { name: /Gel study/ }).closest("ul")!;
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(["Gel study", "Plan sample size", "Trend across conditions"]);
    fireEvent.click(within(group).getByRole("button", { name: /Trend across conditions/ }));
    expect(onOpen).toHaveBeenCalledWith("/results?job=t");
    // a run with no side analysis is its own row
    expect(screen.getByRole("button", { name: /Other run/ }).closest("ul")).not.toBe(group);
  });
});
