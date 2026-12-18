import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TableScroll } from "./TableScroll";

// design r5 R5-2: the Score table's scroll box could not be reached by keyboard (axe scrollable-region-focusable)
describe("a results table's scroll box", () => {
  afterEach(() => vi.restoreAllMocks());

  const table = (
    <TableScroll label="Scores of each image">
      <table>
        <tbody>
          <tr>
            <td>1</td>
          </tr>
        </tbody>
      </table>
    </TableScroll>
  );

  it("is a named region in the Tab order while its table is wider than it", () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(2444);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1144);
    render(table);
    expect(screen.getByRole("region", { name: "Scores of each image" })).toHaveAttribute("tabindex", "0");
  });

  it("adds no stop when the table fits", () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1144);
    const { container } = render(table);
    expect(screen.queryByRole("region")).toBeNull();
    expect(container.querySelector("[tabindex]")).toBeNull();
  });
});
