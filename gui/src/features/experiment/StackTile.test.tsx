import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StackTile } from "./StackTile";

vi.mock("./thumbs", async (orig) => ({ ...(await orig<typeof import("./thumbs")>()), useThumb: () => null }));

const drag = { tile: () => ({}), dragging: null } as unknown as Parameters<typeof StackTile>[0]["drag"];
const noop = () => {};
const tile = (over: Partial<Parameters<typeof StackTile>[0]>) =>
  render(
    <StackTile
      stack={{ id: "s", path: "/d/B/flat.tif", label: null, role: "primary", suggestion: null }}
      shortName="flat"
      channel={0}
      selected={false}
      lifted={false}
      slotBefore={false}
      usesExtras={false}
      drag={drag}
      onSelect={noop}
      onMove={noop}
      onExtra={noop}
      onKeep={noop}
      onLabel={noop}
      onLeaveOut={noop}
      onOpen={noop}
      {...over}
    />,
  );

describe("a stack tile the run cannot use", () => {
  it("says a file the server could not read is unreadable", () => {
    tile({ unreadable: "the file is truncated" });
    const button = screen.getByRole("button", { name: "flat, unreadable" });
    expect(button.textContent).toContain("Unreadable");
    expect(button.getAttribute("title")).toBe("flat.tif cannot be read: the file is truncated");
  });

  it("says a file that was read but cannot be measured is not measurable, never unreadable", () => {
    tile({ unreadable: "it is a single 2D image, and this analysis measures z-stacks", unfit: true });
    const button = screen.getByRole("button", { name: "flat, cannot be measured" });
    expect(button.textContent).toContain("Not measurable");
    expect(button.textContent).not.toContain("Unreadable");
    expect(button.getAttribute("title")).toBe("flat.tif cannot be measured: it is a single 2D image, and this analysis measures z-stacks");
  });
});
