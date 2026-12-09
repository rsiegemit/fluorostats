import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RunsToggle } from "./RunIndex";

describe("All runs", () => {
  it("opens the list of runs and folds it again on Escape, back on its toggle", async () => {
    render(
      <RunsToggle open={false}>
        <button type="button">Dextran domains</button>
      </RunsToggle>,
    );
    const toggle = screen.getByRole("button", { name: "All runs" });
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole("button", { name: "Dextran domains" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "Dextran domains" })).toBeNull();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveFocus();
  });

  it("stays open while no run is chosen", async () => {
    render(
      <RunsToggle open>
        <button type="button">Dextran domains</button>
      </RunsToggle>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Dextran domains" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Dextran domains" })).toBeInTheDocument();
  });
});
