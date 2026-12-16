import { render, screen } from "@testing-library/react";
import { useState } from "react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ChartTally, useChartTally, useTallied } from "./chartTally";

function Chart({ title }: { title: string }) {
  useTallied(title);
  return <p>{title}</p>;
}

function Run({ path }: { path: string }) {
  const { count, say } = useChartTally(path);
  const [shown, setShown] = useState(true);
  return (
    <ChartTally.Provider value={say}>
      <output>{count ?? "none"}</output>
      <button onClick={() => setShown(false)}>Tables</button>
      {shown && ["F1 by condition", "Dice by condition", "F1 by condition"].map((t, i) => <Chart key={i} title={t} />)}
    </ChartTally.Provider>
  );
}

describe("the count of a charted run's figures", () => {
  it("counts each chart drawn once and keeps the count when its tab is left", async () => {
    const { rerender } = render(<Run path="/a" />);
    expect(screen.getByRole("status").textContent).toBe("2");
    await userEvent.click(screen.getByRole("button", { name: "Tables" }));
    expect(screen.getByRole("status").textContent).toBe("2");
    rerender(<Run path="/b" />);
    expect(screen.getByRole("status").textContent).toBe("none");
  });

  it("is a no-op outside a counted run", () => {
    render(<Chart title="x" />);
    expect(screen.getByText("x")).toBeInTheDocument();
  });
});
