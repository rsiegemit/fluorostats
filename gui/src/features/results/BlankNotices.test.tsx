import { render, screen, within } from "@testing-library/react";
import type { Run } from "@/api/types";
import { BlankNotices } from "./BlankNotices";

const run = (config: Record<string, unknown> | null): Run => ({ path: "/out", tool: "quant3d", config, files: [] });

describe("BlankNotices", () => {
  it("names each file a folder run left out as a blank", () => {
    render(<BlankNotices run={run({ tool: "quant3d", blanks_left_out: ["/d/A/blank.tif", "/d/B/no fluo.tif"] })} />);
    const list = screen.getByRole("list", { name: "Files left out as blanks" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["A/blank.tifnamed as a blank", "B/no fluo.tifnamed as a blank"]);
    expect(screen.getByText("2 files left out as blanks")).toBeInTheDocument();
  });

  it("names each stack deeper than its blank, with both depths", () => {
    const short = [{ group: "Short blank", stack: "sample 1", blank_depth_um: 36, stack_depth_um: 92 }];
    render(<BlankNotices run={run({ tool: "depth", blank_shorter_than_stacks: short })} />);
    expect(screen.getByText("The blank is shorter than 1 stack")).toBeInTheDocument();
    const item = within(screen.getByRole("list", { name: "Stacks deeper than their blank" })).getByRole("listitem");
    expect(item).toHaveTextContent("Short blank/sample 1blank to 36 µm of 92 µm");
    expect(screen.queryByRole("list", { name: "Files left out as blanks" })).toBeNull();
  });

  it("says nothing when the run left nothing out and every blank was deep enough", () => {
    const { container } = render(<BlankNotices run={run({ tool: "depth", blank_shorter_than_stacks: [] })} />);
    expect(container).toBeEmptyDOMElement();
    expect(render(<BlankNotices run={run(null)} />).container).toBeEmptyDOMElement();
  });
});
