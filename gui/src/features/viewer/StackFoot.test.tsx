import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StackFoot } from "./StackFoot";

describe("the zoom and scale bar on the image", () => {
  it("are each read by one name, not as loose pieces of text", () => {
    render(<StackFoot view={{ zoom: 2, tx: 0, ty: 0 }} loading={false} zoom={200} />);
    expect(screen.getByRole("img", { name: "Zoom 200 %" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /^Scale bar \d+ µm$/ })).toBeInTheDocument();
  });

  it("leave the zoom out on an image too small to carry both, the scale bar kept (r13 aes X19)", () => {
    render(<StackFoot view={{ zoom: 0.16, tx: 0, ty: 0 }} loading={false} zoom={16} paneWidth={120} />);
    expect(screen.queryByRole("img", { name: /^Zoom/ })).toBeNull();
    expect(screen.getByRole("img", { name: /^Scale bar/ })).toBeInTheDocument();
  });
});
