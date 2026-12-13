// An exported figure's key for extra fields is drawn in the ink, never one condition's colour (r13 walk-1 L-12).

import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EXTRA_KEY, Key } from "./chartMarks";

describe("Key", () => {
  it("draws its hollow dot with the key's own ink and says what it is", () => {
    const { container } = render(
      <svg>
        <Key x={0} y={10} />
      </svg>,
    );
    expect(container.querySelector("circle")?.getAttribute("style")).toBeNull();
    expect(container.textContent).toBe(EXTRA_KEY);
  });
});
