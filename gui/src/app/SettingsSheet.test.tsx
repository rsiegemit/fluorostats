import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { singleKeysOn } from "@/lib/shortcuts";
import { useMenuFlag, useMenuState } from "@/lib/host/menuState";
import { middlePath } from "@/lib/format";
import { openSettings, SettingsHost, useSettingsSheet } from "./SettingsSheet";

const { api } = vi.hoisted(() => ({ api: { roots: vi.fn() } }));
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
      <SettingsHost />
    </QueryClientProvider>,
  );

beforeEach(() => {
  api.roots.mockResolvedValue({ roots: ["/home/me"], workdir: "/home/me/.fluorostats/gui", start: "/home/me/Documents" });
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
