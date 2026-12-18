import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Slider } from "./Slider";

// r45 E45-1: a size converted past the track's end (the slider's range is narrower than what is accepted)
describe("a value past the track's end", () => {
  it("is shown and said as it is, never clamped to the track, with the thumb at the end", () => {
    const onChange = vi.fn();
    render(<Slider label="Smallest object" value={1893} onChange={onChange} min={0} max={500} limits={[0, null]} unit="µm³" />);
    expect((screen.getByRole("textbox", { name: "Smallest object value" }) as HTMLInputElement).value.replace(/\D/g, "")).toBe("1893");
    const track = screen.getByRole("slider", { name: "Smallest object" });
    expect(track).toHaveAttribute("aria-valuetext", "1893 µm³");
    expect(track.style.getPropertyValue("--pct")).toBe("100%");
    expect(onChange).not.toHaveBeenCalled();
  });
});
