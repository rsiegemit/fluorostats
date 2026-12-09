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
