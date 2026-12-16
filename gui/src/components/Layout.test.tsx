import { fireEvent, render, screen } from "@testing-library/react";
import { Disclosure } from "./Layout";

describe("Disclosure", () => {
  it("says what a click will do: Show while folded, Hide while open", () => {
    render(
      <Disclosure summary="Show log" openSummary="Hide log">
        <p>the log</p>
      </Disclosure>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Show log" }));
    expect(screen.getByText("the log")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hide log" }));
    expect(screen.queryByText("the log")).toBeNull();
    expect(screen.getByRole("button", { name: "Show log" })).toHaveAttribute("aria-expanded", "false");
  });
});
