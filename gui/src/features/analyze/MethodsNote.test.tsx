import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { host } from "@/lib/host";
import { MethodsNote } from "./MethodsNote";

// r43 r1b L11: a copy that fails says so in the words of where the page runs
describe("a methods note whose copy fails", () => {
  afterEach(() => vi.restoreAllMocks());
  const fail = async () => {
    vi.spyOn(host, "copyText").mockRejectedValue(new Error("denied"));
    render(<MethodsNote text="Stacks were segmented." />);
    fireEvent.click(screen.getByRole("button", { name: /copy methods/i }));
    return screen.findByText(/Select the text and copy it instead/);
  };

  it("blames the browser in a browser tab", async () => {
    expect(await fail()).toHaveTextContent("The browser blocked copying. Select the text and copy it instead.");
  });

  it("says only that copying failed in the desktop app", async () => {
    vi.spyOn(host, "desktop", "get").mockReturnValue(true);
    expect(await fail()).toHaveTextContent("Copying failed. Select the text and copy it instead.");
  });
});
