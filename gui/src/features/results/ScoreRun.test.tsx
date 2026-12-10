import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Run } from "@/api/types";
import { ScoreRun } from "./ScoreRun";

const at = (tool: string, url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <ScoreRun run={{ tool, config: {} } as unknown as Run} path="/runs/a" />
    </MemoryRouter>,
  );

beforeAll(() => {
  // jsdom has no <dialog> methods
  HTMLDialogElement.prototype.showModal ??= vi.fn(function (this: HTMLDialogElement) {
    this.open = true;
  });
  HTMLDialogElement.prototype.close ??= vi.fn(function (this: HTMLDialogElement) {
    this.open = false;
  });
});

describe("Score against ground truth on a run", () => {
  it("says an analysis that saves no label images cannot be scored, never to turn on a setting it lacks", () => {
    at("domains", "/results?score=1");
    expect(screen.getByText("Scoring is not available for this analysis")).toBeInTheDocument();
    expect(screen.getByText(/Only 3D network and coverage and 2D coverage can save their objects that way/)).toBeInTheDocument();
  });

  it("shows nothing on such a run unless scoring was asked for", () => {
    const { container } = at("depth", "/results");
    expect(container).toBeEmptyDOMElement();
  });

  it("tells a 2D or 3D run that saved none how to make one that does", () => {
    at("quant3d", "/results?score=1");
    expect(screen.getByText("This run did not save its objects")).toBeInTheDocument();
  });
});
