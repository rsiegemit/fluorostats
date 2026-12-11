import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { HelpHost, openHelp, useHelpSheet } from "./HelpSheet";
import { openSettings, SettingsHost, useSettingsSheet } from "./SettingsSheet";

const { api } = vi.hoisted(() => ({ api: { health: vi.fn(), roots: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

// jsdom has no <dialog> methods
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute("open");
};

beforeEach(() => {
  api.health.mockResolvedValue({ status: "ok", version: "0.9.1" });
  api.roots.mockResolvedValue({ roots: ["/home/me"], workdir: "/home/me/.fluorostats/gui" });
  useHelpSheet.setState({ open: false });
  useSettingsSheet.setState({ open: false });
});

describe("the app's sheets", () => {
  it("show one at a time: a sheet opened over another replaces it", () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <HelpHost />
        <SettingsHost />
      </QueryClientProvider>,
    );
    act(() => openHelp());
    expect(screen.getByRole("dialog", { name: "FluoroStats Help" })).toBeInTheDocument();
    act(() => openSettings());
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    act(() => openHelp());
    expect(screen.queryByRole("dialog", { name: "Settings" })).toBeNull();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });
});
