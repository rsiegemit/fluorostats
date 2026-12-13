import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Run } from "@/api/types";
import { CATALOG } from "@/test/catalog";
import { BlankNotices, shortTitle } from "./BlankNotices";

/** Opens every folded notice, as a click on its Show does. */
const unfold = () => screen.getAllByRole("button", { name: "Show" }).forEach((b) => fireEvent.click(b));

const run = (config: Record<string, unknown> | null): Run => ({ path: "/out", tool: "quant3d", config, files: [] });

describe("BlankNotices", () => {
  it("names the extra fields a 3D or 2D run recorded but did not measure, beside the blanks", () => {
    const groups = [
      { name: "A", stacks: [{ path: "/d/A/s1.tif" }, { path: "/d/A/field 2.tif", role: "aux" }] },
      { name: "B", stacks: [{ path: "/d/B/s1.tif" }, { path: "/d/B/extra.tif", role: "aux" }] },
    ];
    render(<BlankNotices analyses={CATALOG} run={run({ tool: "quant3d", resolved: { groups } })} />);
    unfold();
    expect(screen.getByText("2 extra fields not measured.")).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Extra fields not measured" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["A/field 2.tifrecorded as an extra field", "B/extra.tifrecorded as an extra field"]);
  });

  it("says nothing of extra fields an analysis measures (Live/Dead, depth): they are on the board", () => {
    const groups = [{ name: "A", stacks: [{ path: "/d/A/s1.tif" }, { path: "/d/A/f.tif", role: "aux" }] }];
    const { container } = render(<BlankNotices analyses={CATALOG} run={{ ...run({ tool: "viability", resolved: { groups } }), tool: "viability" }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("names each file a folder run left out, chosen as a blank", () => {
    render(<BlankNotices analyses={CATALOG} run={run({ tool: "quant3d", blanks_left_out: ["/d/A/blank.tif", "/d/B/no fluo.tif"] })} />);
    unfold();
    const list = screen.getByRole("list", { name: "Files left out as blanks" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["A/blank.tifchosen as a blank", "B/no fluo.tifchosen as a blank"]);
    expect(screen.getByText("2 files left out as blanks.")).toBeInTheDocument();
  });

  it("names each file a folder run left out by itself, and why (r14 corr M-D, H-B)", () => {
    const left_out_auto = [
      { file: "/d/B/empty.png", why: "empty" },
      { file: "/d/A/c1.jpg", why: "copy", kept: "/d/A/c1.png" },
      { file: "/d/C/p.png", why: "preview" },
    ];
    render(<BlankNotices analyses={CATALOG} run={run({ tool: "quant2d", left_out_auto })} />);
    unfold();
    expect(screen.getByText("3 files in the folder left out by the run itself.")).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Files the run left out by itself" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "B/empty.pngempty (0 bytes): nothing to read",
      "A/c1.jpga copy in another format; c1.png measured",
      "C/p.pnga preview beside its raw stack",
    ]);
  });

  it("never counts again a file the user left out among those the run left out by itself (r15 hardcoded G1)", () => {
    const left_out_auto = [{ file: "/d/x/empty.tif", why: "empty" }];
    const { container } = render(<BlankNotices analyses={CATALOG} run={run({ tool: "quant2d", left_out_auto })} leftOut={["/d/x/empty.tif"]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("names each file named like a blank that was measured as a sample", () => {
    const files = ["/d/Control/Control 1.tif", "/d/A/blank 1.tif", "/d/A/blank 2.tif", "/d/B/b1.tif"];
    render(<BlankNotices analyses={CATALOG} run={run({ tool: "quant3d", files_read: { files } })} />);
    unfold();
    const list = screen.getByRole("list", { name: "Files named like blanks, measured as samples" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["A/blank 1.tifmeasured as a sample", "A/blank 2.tifmeasured as a sample"]);
    expect(screen.getByText("2 files named like blanks, measured as samples.")).toBeInTheDocument();
  });

  it("names each stack deeper than its blank, with both depths", () => {
    const short = [{ group: "Short blank", stack: "sample 1", blank_depth_um: 36, stack_depth_um: 91.99999999999999 }];
    render(<BlankNotices analyses={CATALOG} run={run({ tool: "depth", blank_shorter_than_stacks: short })} />);
    unfold();
    expect(screen.getAllByText(/^Short blank’s blank is shallower than 1 of its stacks \(by 56\sµm\)/).length).toBeGreaterThan(0);
    // "Show" is described by its note (a11y R12)
    expect(screen.getByRole("button", { name: "Hide" })).toHaveAccessibleDescription("Short blank\u2019s blank is shallower than 1 of its stacks (by 56\u00a0µm)");
    const item = within(screen.getByRole("list", { name: "Stacks deeper than their blank" })).getByRole("listitem");
    expect(item).toHaveTextContent("Short blank/sample 1blank to 36 µm of 92 µm");
    expect(screen.queryByRole("list", { name: "Files left out as blanks" })).toBeNull();
  });

  it("names the conditions' blanks and lists each deeper stack once, by how much (paper 11, fd L9)", () => {
    const row = (group: string, stack: string, blank: number, depth: number) => ({ group, stack, blankDepth: blank, stackDepth: depth });
    expect(shortTitle([row("Gel A", "a1", 475.2, 480), row("Gel B", "b1", 475.2, 499.2), row("Gel B", "b1", 475.2, 499.2)])).toBe("The blanks are shallower than 2 of the stacks (by 4.8–24\u00a0µm)");
    expect(shortTitle([row("Gel A", "a1", 400, 480), row("Gel A", "a2", 400, 480)])).toBe("Gel A\u2019s blank is shallower than 2 of its stacks (by 80\u00a0µm)");
    // blanks every condition shares are never one condition's (r13 paper N8)
    expect(shortTitle([row("Gel A", "a2", 400, 480)], 6)).toBe("The shared blanks are shallower than 1 stack (by 80\u00a0µm)");
  });

  it("says a shortfall of 2 % or less in one quiet line, each stack named once", () => {
    const short = [
      { group: "4h", stack: "4h 4h_2", blank_depth_um: 235.2, stack_depth_um: 240 },
      { group: "24 h", stack: "24 h (3)", blank_depth_um: 235.2, stack_depth_um: 240 },
    ];
    render(<BlankNotices analyses={CATALOG} run={run({ tool: "depth", blank_shorter_than_stacks: short })} />);
    expect(screen.queryByText(/^The blank is shorter than/)).toBeNull();
    expect(screen.getByRole("note")).toHaveTextContent(
      "The blank ends up to 4.8 µm (2 %) above the bottom of 2 stacks (4h_2, 24 h (3)); below its last slice, that slice's level is subtracted.",
    );
  });

  it("names each stack whose blank was imaged at another size, with both sizes", () => {
    const sized = [{ group: "Gel A", stack: "Gel A short 1", stack_yx: [1024, 1024], blank_yx: [512, 512] }];
    render(<BlankNotices analyses={CATALOG} run={run({ tool: "depth", blank_size_differs: sized })} />);
    unfold();
    expect(screen.getByText("The blank of Gel A was imaged at another size than 1 stack.")).toBeInTheDocument();
    const item = within(screen.getByRole("list", { name: "Stacks imaged at another size than their blank" })).getByRole("listitem");
    expect(item).toHaveTextContent("Gel A short 11024 × 1024 pixels; blank 512 × 512");
  });

  it("says conditions named by numbers as conditions (r13 walk-2 L19)", () => {
    const sized = ["1", "2"].map((group) => ({ group, stack: `${group} a`, stack_yx: [1024, 1024], blank_yx: [512, 512] }));
    render(<BlankNotices analyses={CATALOG} run={run({ tool: "depth", blank_size_differs: sized })} />);
    expect(screen.getByText("The blanks of conditions 1 and 2 were imaged at another size than 2 stacks.")).toBeInTheDocument();
  });

  it("folds each notice to its title until Show opens it", () => {
    const short = [{ group: "Short blank", stack: "sample 1", blank_depth_um: 36, stack_depth_um: 92 }];
    render(<BlankNotices analyses={CATALOG} run={run({ tool: "depth", blank_shorter_than_stacks: short })} />);
    const show = screen.getByRole("button", { name: "Show" });
    expect(show).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list", { name: "Stacks deeper than their blank" })).toBeNull();
    fireEvent.click(show);
    expect(screen.getByRole("button", { name: "Hide" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("list", { name: "Stacks deeper than their blank" })).toBeInTheDocument();
  });

  it("says nothing when the run left nothing out and every blank was deep enough", () => {
    const { container } = render(<BlankNotices analyses={CATALOG} run={run({ tool: "depth", blank_shorter_than_stacks: [] })} />);
    expect(container).toBeEmptyDOMElement();
    expect(render(<BlankNotices analyses={CATALOG} run={run(null)} />).container).toBeEmptyDOMElement();
  });
});
