import { render, screen } from "@testing-library/react";
import { Notice } from "./Feedback";

describe("Notice", () => {
  it("is a note in place unless it answers what the user just did; an error is always an alert", () => {
    render(
      <>
        <Notice>Most structures are left out.</Notice>
        <Notice live>Choose a measure.</Notice>
        <Notice tone="error">The run did not start.</Notice>
      </>,
    );
    expect(screen.getByRole("note")).toHaveTextContent("Most structures are left out.");
    expect(screen.getByRole("status")).toHaveTextContent("Choose a measure.");
    expect(screen.getByRole("alert")).toHaveTextContent("The run did not start.");
  });
});

describe("a note's mark (design r4 R4-14)", () => {
  it("draws no bullet before a note, only an error's dot", () => {
    const { container, rerender } = render(<Notice tone="info">The folder has no sub-folders.</Notice>);
    expect(container.querySelector("[class*='dotMark']")).toBeNull();
    rerender(<Notice tone="error">The run failed.</Notice>);
    expect(container.querySelector("[class*='dotMark']")).not.toBeNull();
  });
});
