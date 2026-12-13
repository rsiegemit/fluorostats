import { act, fireEvent, render, screen } from "@testing-library/react";

// a desktop host whose system calls are recorded
const fake = vi.hoisted(() => ({ revealLabel: "Show in Finder" as string | null, reveal: vi.fn(async () => {}), copyText: vi.fn(async () => {}) }));
vi.mock("@/lib/host", () => ({ host: fake }));

import { elidedPath, PathValue } from "./PathValue";

const PATH = "/private/tmp/some/long/folder/of/the/run/experiment.json";

beforeEach(() => {
  vi.clearAllMocks();
  fake.revealLabel = "Show in Finder";
});

describe("a path as a value", () => {
  it("shows the file's name, the whole path on hover, and copies or reveals the whole path", async () => {
    render(<PathValue path={PATH} />);
    const name = screen.getByText("experiment.json");
    expect(name).toHaveAttribute("title", PATH);
    expect(screen.queryByText(PATH)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show in Finder: experiment.json" }));
    expect(fake.reveal).toHaveBeenCalledWith(PATH);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy path: experiment.json" })));
    expect(fake.copyText).toHaveBeenCalledWith(PATH);
    expect(screen.getByRole("button", { name: "Copied: experiment.json" })).toBeInTheDocument();
  });

  it("offers only Copy path where a path cannot be shown (the browser)", () => {
    fake.revealLabel = null;
    render(<PathValue path={PATH} />);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Copy path"]);
  });

  it("can show a folder's path cut in its middle instead of its name alone", () => {
    render(<PathValue path="/home/me/.fluorostats/gui" show="path" />);
    // whole on one line, its last folder in a part of its own that never gives way
    expect(screen.getByTitle("/home/me/.fluorostats/gui")).toHaveTextContent(/^\/home\/me\/.fluorostats\/gui$/);
    expect(screen.getByText("/gui")).toBeInTheDocument();
  });

  it("cuts every long path the same way: its first folder, then its last, whatever their lengths", () => {
    expect(elidedPath("/Users/someone/Documents/Experiments/2026/Lab Gel Dextran")).toBe("/Users/…/Lab Gel Dextran");
    expect(elidedPath("/Users/someone/Library/Application Support/FluoroStats/runs")).toBe("/Users/…/runs");
    expect(elidedPath("C:\\Users\\someone\\Documents\\Experiments\\2026\\Gel study")).toBe("C:\\…\\Gel study");
    expect(elidedPath("/data/Gel study")).toBe("/data/Gel study");
    // a list of folders cut alike, a short path too (r13 aes X17)
    expect(elidedPath("/Users/me/Downloads/Projects/Gel", true)).toBe("/Users/…/Gel");
    expect(elidedPath("/data/Gel study", true)).toBe("/data/Gel study");
  });
});
