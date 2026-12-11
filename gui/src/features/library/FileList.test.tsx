import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { Entry } from "@/api/types";
import { FileList } from "./FileList";

const folder = (name: string) => ({ name, path: `/d/${name}`, kind: "folder", size: null, modified: 0, format: null, reader_missing: null }) as Entry;

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

describe("FileList", () => {
  it("says the row's keyboard action once, under the list, for the current row only", () => {
    const action = () => ({ label: "Use as experiment", icon: null, run: () => {} });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <FileList entries={[folder("A"), folder("B"), folder("C")]} label="Files" onOpen={() => {}} action={action} />
      </QueryClientProvider>,
    );
    expect(screen.getAllByText("Shift+Enter: Use as experiment")).toHaveLength(1);
    const rows = screen.getAllByRole("option");
    expect(rows.every((r) => !r.title.includes("Shift+Enter"))).toBe(true);
    const hint = screen.getByText("Shift+Enter: Use as experiment");
    expect(rows[0]).toHaveAttribute("aria-describedby", hint.id);
    expect(rows[1]).not.toHaveAttribute("aria-describedby");
  });
});
