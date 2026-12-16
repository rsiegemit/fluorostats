import { render, screen } from "@testing-library/react";
import { useFocusRunWhenReady } from "./useFocusRunWhenReady";

function Footer({ asking, ready }: { asking: string | null; ready: boolean }) {
  const { status, run } = useFocusRunWhenReady(ready, null, asking);
  return (
    <>
      <div ref={status} tabIndex={-1} data-testid="status" />
      {asking && <button type="button">Answer</button>}
      <button ref={run} type="button" disabled={!ready}>
        Run
      </button>
    </>
  );
}

describe("focus after a question is answered without running", () => {
  it("returns to Run, never dropped to the page with the question's buttons", () => {
    const { rerender } = render(<Footer asking="noBlank" ready={false} />);
    screen.getByRole("button", { name: "Answer" }).focus();
    rerender(<Footer asking={null} ready />);
    expect(screen.getByRole("button", { name: "Run" })).toHaveFocus();
  });

  it("waits on the status line while Run cannot be pressed", () => {
    const { rerender } = render(<Footer asking="time" ready={false} />);
    screen.getByRole("button", { name: "Answer" }).focus();
    rerender(<Footer asking={null} ready={false} />);
    expect(screen.getByTestId("status")).toHaveFocus();
  });

  it("leaves focus where the user put it", () => {
    const { rerender } = render(<Footer asking="time" ready={false} />);
    screen.getByTestId("status").focus();
    rerender(<Footer asking={null} ready />);
    expect(screen.getByTestId("status")).toHaveFocus();
  });
});
