import { render, screen } from "@testing-library/react";
import type { Run } from "@/api/types";
import { ChannelSetsNotice } from "./ChannelSetsNotice";

const { table } = vi.hoisted(() => ({ table: { current: null as unknown } }));
vi.mock("@/api/hooks", async (orig) => ({ ...(await orig<typeof import("@/api/hooks")>()), useTable: () => ({ data: table.current }) }));
vi.mock("./hooks", () => ({ useSummarySpec: () => ({ perSample: "per_file.csv", groupColumn: "condition" }) }));

const run = { tool: "quant3d", path: "/r", files: [{ name: "per_file.csv", path: "/r/per_file.csv", kind: "table" }] } as unknown as Run;

describe("the board says when conditions were measured on different channels (r13 walk-2 M4)", () => {
  it("names them above the results", () => {
    table.current = {
      columns: ["condition", "shape", "channel_used", "role"],
      rows: [
        ["Stained", "(3, 4, 8, 8)", "1 (Alexa Fluor 488)", "primary"],
        ["Dyed", "(2, 4, 8, 8)", "0 (Alexa Fluor 568)", "primary"],
        // an extra field is never measured: it says nothing of the conditions' channels
        ["Dyed", "(4, 4, 8, 8)", "3 (DAPI)", "aux"],
      ],
    };
    render(<ChannelSetsNotice run={run} />);
    expect(screen.getByText("Conditions measured on different channels or stains.")).toBeInTheDocument();
    expect(screen.getByText(/Stained on channel 2 of 3 \(Alexa Fluor 488\); Dyed on channel 1 of 2 \(Alexa Fluor 568\)\./)).toBeInTheDocument();
    // the title says it once: the body does not repeat it (r15 depth walk R1)
    expect(screen.queryByText(/The conditions were measured on different channels/)).toBeNull();
    expect(screen.getByText(/imaged with different stain sets, so one channel may not show the same thing in each/)).toBeInTheDocument();
  });

  it("says nothing when they share one", () => {
    table.current = { columns: ["condition", "channel_used"], rows: [["A", 0], ["B", 0]] };
    const { container } = render(<ChannelSetsNotice run={run} />);
    expect(container).toBeEmptyDOMElement();
  });
});
