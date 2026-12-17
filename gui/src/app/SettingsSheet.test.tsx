import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { singleKeysOn } from "@/lib/shortcuts";
import { useMenuFlag, useMenuState } from "@/lib/host/menuState";
import { middlePath } from "@/lib/format";
import { host } from "@/lib/host";
import type { Updates } from "@/lib/host/types";
import { openSettings, SettingsHost, useSettingsSheet } from "./SettingsSheet";
import { useUpdateSheet } from "./UpdateSheet";

const { api } = vi.hoisted(() => ({ api: { roots: vi.fn(), device: vi.fn(), setDevice: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api }));

// jsdom has no <dialog> methods
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute("open");
};

const INSTALL = "an install line only the engine knows";

const wrap = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SettingsHost />
    </QueryClientProvider>,
  );

beforeEach(() => {
  api.roots.mockResolvedValue({ roots: ["/home/me"], workdir: "/home/me/.fluorostats/gui", start: "/home/me/Documents" });
  api.device.mockReset().mockResolvedValue({ choice: "auto", gpu: null, message: "no supported GPU found", install: INSTALL });
  api.setDevice.mockReset();
  useSettingsSheet.setState({ open: false });
});
afterEach(() => localStorage.clear());

describe("the settings sheet", () => {
  it("opens from the menu or ⌘, with the settings FluoroStats has, and closes", async () => {
    wrap();
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => openSettings());
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeInTheDocument();
    expect(await screen.findByTitle("/home/me/.fluorostats/gui")).toHaveTextContent("/home/me/.fluorostats/gui");
    // the runs folder's default is a hidden folder: said, so the folder the screens name is found on disk (r13 hc L-f)
    expect(screen.getByText(/^Runs saved in “FluoroStats runs” go here, a hidden folder/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(window, { key: ",", metaKey: true, ctrlKey: true });
    fireEvent.keyDown(window, { key: ",", metaKey: navigator.platform.includes("Mac"), ctrlKey: !navigator.platform.includes("Mac") });
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeInTheDocument();
  });

  it("turns the single-key shortcuts off and on", () => {
    wrap();
    act(() => openSettings());
    const toggle = screen.getByRole("switch", { name: "Single-key shortcuts" });
    expect(singleKeysOn()).toBe(true);
    fireEvent.click(toggle);
    expect(singleKeysOn()).toBe(false);
    fireEvent.click(toggle);
    expect(singleKeysOn()).toBe(true);
  });
});

describe("the settings sheet's device", () => {
  it("says no supported GPU was found and offers no GPU on a computer without one", async () => {
    api.device.mockResolvedValue({ choice: "auto", gpu: null, message: "no supported GPU found", install: INSTALL });
    wrap();
    act(() => openSettings());
    const select = await screen.findByRole("combobox", { name: "Run analyses on" });
    expect(select).toHaveValue("auto");
    expect(screen.getByRole("option", { name: "GPU (not available)" })).toBeDisabled();
    const hint = screen.getByText(/^No supported GPU found, so Automatic uses the CPU/);
    expect(select).toHaveAccessibleDescription(hint.textContent!);
    // the sentence says what happens; how to get a GPU is behind its own line, never prose in the hint (design r2 N4)
    expect(hint).toHaveTextContent(/^No supported GPU found, so Automatic uses the CPU and GPU cannot be chosen\.$/);
    expect(hint).not.toHaveTextContent(INSTALL);
  });

  it("keeps the engine's install line behind 'How to use a GPU', as a command to copy and what it needs in words", async () => {
    const copyText = vi.spyOn(host, "copyText").mockResolvedValue(undefined);
    api.device.mockResolvedValue({ choice: "auto", gpu: null, message: "no supported GPU found", install: `pip install "fluorostats[gpu] @ source" (an NVIDIA GPU with CUDA 12)` });
    wrap();
    act(() => openSettings());
    await screen.findByRole("combobox", { name: "Run analyses on" });
    const how = screen.getByText("How to use a GPU").closest("details")!;
    expect(how).not.toHaveAttribute("open");
    expect(how).toHaveTextContent("Install it in the Python that runs FluoroStats, then restart FluoroStats. It needs an NVIDIA GPU with CUDA 12.");
    expect(within(how).getByText('pip install "fluorostats[gpu] @ source"')).toBeInTheDocument();
    fireEvent.click(within(how).getByRole("button", { name: "Copy command: install for a GPU" }));
    await waitFor(() => expect(copyText).toHaveBeenCalledWith('pip install "fluorostats[gpu] @ source"'));
  });

  it("offers no install line where a GPU is found", async () => {
    api.device.mockResolvedValue({ choice: "auto", gpu: "NVIDIA H100", message: "NVIDIA H100", install: INSTALL });
    wrap();
    act(() => openSettings());
    await screen.findByRole("combobox", { name: "Run analyses on" });
    expect(screen.queryByText("How to use a GPU")).toBeNull();
  });

  it("shows the group at once, with the choice disabled, while the engine looks for a GPU", async () => {
    api.device.mockReturnValue(new Promise(() => undefined));
    wrap();
    act(() => openSettings());
    expect(screen.getByRole("region", { name: "Computing" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Run analyses on" })).toBeDisabled();
    expect(screen.getByText("Looking for a GPU…")).toBeInTheDocument();
  });

  it("says so when the engine does not answer", async () => {
    api.device.mockRejectedValue(new Error("down"));
    wrap();
    act(() => openSettings());
    expect(await screen.findByText("The engine did not say which GPU this computer has.")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Run analyses on" })).toBeDisabled();
  });

  it("names the GPU and keeps the choice made", async () => {
    api.device.mockResolvedValue({ choice: "auto", gpu: "NVIDIA H100", message: "NVIDIA H100", install: INSTALL });
    api.setDevice.mockResolvedValueOnce({ choice: "gpu", gpu: "NVIDIA H100", message: "NVIDIA H100", install: INSTALL });
    wrap();
    act(() => openSettings());
    const select = await screen.findByRole("combobox", { name: "Run analyses on" });
    expect(screen.getByText(/^GPU: NVIDIA H100\./)).toBeInTheDocument();
    await act(async () => fireEvent.change(select, { target: { value: "gpu" } }));
    expect(api.setDevice).toHaveBeenCalledWith("gpu");
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Run analyses on" })).toHaveValue("gpu"));
    api.setDevice.mockRejectedValueOnce(new Error("refused")); // refused: the engine's choice is asked again
    await act(async () => fireEvent.change(select, { target: { value: "cpu" } }));
    await waitFor(() => expect(api.device).toHaveBeenCalledTimes(2));
  });
});

describe("the settings sheet's updates", () => {
  const mutable = host as { updates: Updates | null };
  afterEach(() => {
    mutable.updates = null;
    useUpdateSheet.setState({ shown: null });
  });

  it("has no Updates where the app cannot update itself (a browser tab)", () => {
    wrap();
    act(() => openSettings());
    expect(screen.queryByRole("region", { name: "Updates" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Check for Updates…" })).toBeNull();
  });

  it("names the version running and checks for a newer one when asked", async () => {
    const check = vi.fn(async () => null);
    mutable.updates = { check, relaunch: vi.fn() };
    vi.spyOn(host, "version").mockResolvedValue("1.1.0");
    wrap();
    act(() => openSettings());
    expect(await screen.findByText("Version 1.1.0")).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Check for Updates…" })));
    expect(check).toHaveBeenCalledOnce();
    expect(useUpdateSheet.getState().shown).toEqual({ step: "current", version: "1.1.0" });
  });
});

describe("middlePath", () => {
  it("cuts a long path in its middle, never inside its last folder's name", () => {
    expect(middlePath("/home/me/.fluorostats/gui")).toBe("/home/me/.fluorostats/gui");
    const cut = middlePath("/private/tmp/claude-501/-Users-someone-Downloads-Projects/3918f4f3-e5a7-4a32/scratchpad/work");
    expect(cut.length).toBeLessThanOrEqual(46);
    expect(cut.startsWith("/private/tmp/")).toBe(true);
    expect(cut.endsWith("…/work")).toBe(true);
    expect(middlePath("C:\\Users\\me\\AppData\\Local\\FluoroStats\\runs\\of\\the\\lab\\results", 24)).toBe("C:\\Users\\me\\…\\results");
    expect(middlePath(`/${"x".repeat(60)}`, 10)).toBe(`…/${"x".repeat(60)}`);
  });
});

describe("the menu's state", () => {
  it("holds a view's flag while it is shown and lets it go after", () => {
    const { rerender, unmount } = renderHook(({ on }) => useMenuFlag("runBlocked", on), { initialProps: { on: true } });
    expect(useMenuState.getState().runBlocked).toBe(true);
    rerender({ on: false });
    expect(useMenuState.getState().runBlocked).toBe(false);
    rerender({ on: true });
    unmount();
    expect(useMenuState.getState()).toMatchObject({ runBlocked: false, canSave: false, canExport: false });
  });
});
