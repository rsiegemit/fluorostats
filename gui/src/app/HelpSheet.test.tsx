import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { host } from "@/lib/host";
import { FILES_AND_FOLDERS } from "@/lib/host/openPaths";
import { HelpHost, openHelp, useHelpSheet } from "./HelpSheet";

const { api } = vi.hoisted(() => ({ api: { health: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

// jsdom has no <dialog> methods
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute("open");
};

const wrap = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <HelpHost />
    </QueryClientProvider>,
  );

beforeEach(() => {
  api.health.mockResolvedValue({ status: "ok", version: "0.9.1", help: "https://example.org" });
  useHelpSheet.setState({ open: false });
});
afterEach(() => vi.restoreAllMocks());

describe("the help sheet", () => {
  it("is the app's own help, offline: from a folder of stacks to a figure, with the version", async () => {
    const external = vi.spyOn(host, "openExternal");
    wrap();
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => openHelp());
    const sheet = screen.getByRole("dialog", { name: "FluoroStats Help" });
    for (const part of ["Open your data", "Explore a stack", "Set up and run an experiment", "Read the results", "Keys"]) {
      expect(screen.getByRole("region", { name: part })).toBeInTheDocument();
    }
    // a dataset is either layout, wherever the help speaks of one: sub-folders per condition, or stacks named by condition
    expect(screen.getByRole("region", { name: "Open your data" })).toHaveTextContent("named by condition (A_1, A_2, B_1)");
    expect(screen.getByRole("region", { name: "Set up and run an experiment" })).toHaveTextContent("or one per name for stacks named by condition");
    expect(await screen.findByText("Version 0.9.1")).toBeInTheDocument();
    expect(sheet).not.toHaveTextContent("github");
    expect(external).not.toHaveBeenCalled();
  });

  it("in the Mac app, says what to allow when a folder cannot be read and opens that System Settings pane", () => {
    vi.spyOn(host, "desktop", "get").mockReturnValue(true);
    vi.spyOn(host, "platform", "get").mockReturnValue("mac");
    const external = vi.spyOn(host, "openExternal").mockResolvedValue();
    wrap();
    act(() => openHelp());
    expect(screen.getByRole("region", { name: "While a run goes on" })).toHaveTextContent("Dock icon shows a badge");
    expect(screen.getByRole("region", { name: "If FluoroStats can’t read a folder" })).toHaveTextContent("Files and Folders");
    fireEvent.click(screen.getByRole("button", { name: "Open System Settings" }));
    expect(external).toHaveBeenCalledWith(FILES_AND_FOLDERS);
  });

  it("hands over to the keyboard sheet", () => {
    const keys = vi.fn();
    window.addEventListener("keydown", keys);
    wrap();
    act(() => openHelp());
    fireEvent.click(screen.getByRole("button", { name: "Show the keyboard shortcuts" }));
    expect(screen.queryByRole("dialog", { name: "FluoroStats Help" })).toBeNull();
    expect(keys).toHaveBeenCalledWith(expect.objectContaining({ key: "?" }));
    window.removeEventListener("keydown", keys);
  });
});
