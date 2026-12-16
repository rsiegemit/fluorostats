import { render, screen } from "@testing-library/react";
import { LiveReadout, unbroken } from "./LiveReadout";

const rows = [
  { key: "a", label: "Penetration constant", value: "—", unit: "µm" },
  { key: "b", label: "Area", value: "22.4", unit: "%" },
];

describe("LiveReadout", () => {
  it("keeps a label's range and unit on one line", () => {
    expect(unbroken("Normalised AUC, 0–100 µm")).toBe("Normalised AUC, 0⁠–⁠100 µm");
    expect(unbroken("Signal left at 240 px")).toBe("Signal left at 240 px");
    expect(unbroken("Structures found")).toBe("Structures found");
    // a symbol at the end keeps to the word before it
    expect(unbroken("Penetration constant λ")).toBe("Penetration constant λ");
    expect(unbroken("Fold change ×")).toBe("Fold change ×");
  });

  it("shows a placeholder, not a verdict, for a value the computing preview has not given yet", () => {
    const { rerender } = render(<LiveReadout rows={rows} computing />);
    expect(screen.queryByText("Not measured")).toBeNull();
    expect(screen.getByText("Computing")).toBeInTheDocument();
    rerender(<LiveReadout rows={rows} computing={false} />);
    expect(screen.getByText("Not measured")).toBeInTheDocument();
    expect(screen.getByText("22.4")).toBeInTheDocument();
  });

  it("puts a dash in the value's own type for a value not measured, with the reason under it in words", () => {
    const why = "The stack ends before the signal falls to 37 %.";
    const { container } = render(<LiveReadout rows={[{ ...rows[0]!, reason: why }, rows[1]!]} computing={false} />);
    const dd = container.querySelector("dd")!;
    expect(dd.querySelector("[data-none]")!.textContent).toBe("—");
    expect(screen.getByText(why)).toBeInTheDocument();
    // read out as words, not as a dash, and the unit never follows a dash
    expect(dd.textContent).toContain("Not measured");
    expect(dd.textContent).not.toContain("µm");
  });

  it("says why when the analysis gave no reason: the value was not measured on this stack", () => {
    const { container } = render(<LiveReadout rows={rows} computing={false} />);
    expect(container.querySelector("[data-none]")!.textContent).toBe("—");
    expect(screen.getByText("Not measured on this stack.")).toBeVisible();
  });

  it("says a reason every unmeasured number shares once, under them all, not under each", () => {
    const why = "No structure lies inside the usable depth.";
    const none = ["a", "b", "c"].map((key) => ({ key, label: key, value: "—", reason: why }));
    const { container } = render(<LiveReadout rows={[...none, rows[1]!]} computing={false} />);
    expect(screen.getAllByText(why)).toHaveLength(1);
    expect(container.querySelector("dl")!.textContent).not.toContain(why);
    // different reasons stay with their own rows
    render(<LiveReadout rows={[{ ...none[0]!, reason: "One." }, { ...none[1]!, reason: "Two." }]} computing={false} />);
    expect(screen.getByText("One.")).toBeInTheDocument();
    expect(screen.getByText("Two.")).toBeInTheDocument();
  });
});
