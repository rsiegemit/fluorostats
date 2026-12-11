import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MoreViews } from "./MoreViews";

const Nothing = () => null;

describe("the views beyond the board", () => {
  it("show one at a time behind a switch that offers only the views this run draws", async () => {
    render(
      <MoreViews
        views={[
          { key: "means", label: "Means", node: <p>condition means</p> },
          { key: "rings", label: "Rings", node: <Nothing /> },
          { key: "tests", label: "Tests", node: <p>every test</p> },
        ]}
      />,
    );
    const choice = screen.getByRole("radiogroup", { name: "More views" });
    expect(choice).toHaveTextContent(/^MeansTests$/);
    expect(screen.getByText("condition means")).toBeVisible();
    expect(screen.getByText("every test")).not.toBeVisible();
    await userEvent.click(screen.getByRole("radio", { name: "Tests" }));
    expect(screen.getByText("every test")).toBeVisible();
    expect(screen.getByText("condition means")).not.toBeVisible();
  });
  it("shows a lone view without a switch, and nothing when no view draws", () => {
    const { rerender } = render(<MoreViews views={[{ key: "a", label: "A", node: <p>alone</p> }, { key: "b", label: "B", node: <Nothing /> }]} />);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.getByText("alone")).toBeVisible();
    rerender(<MoreViews views={[{ key: "b", label: "B", node: <Nothing /> }]} />);
    expect(screen.queryByRole("region", { name: "More views of this run" })).toBeNull();
  });
  it("shows the view its owner asks for, so a link elsewhere on the board can open the tests", () => {
    const views = [
      { key: "means", label: "Means", node: <p>condition means</p> },
      { key: "tests", label: "Tests", node: <p>every test</p> },
    ];
    const { rerender } = render(<MoreViews views={views} chosen={null} onChoose={() => undefined} />);
    expect(screen.getByText("condition means")).toBeVisible();
    rerender(<MoreViews views={views} chosen="tests" onChoose={() => undefined} />);
    expect(screen.getByText("every test")).toBeVisible();
    expect(screen.getByRole("radio", { name: "Tests" })).toHaveAttribute("aria-checked", "true");
  });
});
