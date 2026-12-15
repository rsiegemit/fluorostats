import { act, fireEvent, render, screen } from "@testing-library/react";
import { host } from "@/lib/host";
import type { AvailableUpdate, Updates } from "@/lib/host/types";
import { CHECK_EVERY_MS, checkForUpdates, UpdateHost, useUpdateSheet } from "./UpdateSheet";

// jsdom has no <dialog> methods
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute("open");
};

/** A newer version whose install reports `steps` of progress, then ends as `end` says. */
function release(steps: [number, number | null][] = [], end: Promise<void> = Promise.resolve()): AvailableUpdate {
  return {
    version: "1.2.0",
    notes: "Faster runs.\nA new chart.",
    install: vi.fn(async (progress: (done: number, total: number | null) => void) => {
      steps.forEach(([done, total]) => progress(done, total));
      await end;
    }),
  };
}

const updatesWith = (check: Updates["check"]): Updates => ({ check: vi.fn(check), relaunch: vi.fn(async () => undefined) });
const online = (on: boolean) => vi.spyOn(navigator, "onLine", "get").mockReturnValue(on);

beforeEach(() => {
  useUpdateSheet.setState({ shown: null });
  vi.spyOn(host, "version").mockResolvedValue("1.1.0");
  online(true);
});
afterEach(() => vi.restoreAllMocks());

describe("the app's updates", () => {
  it("says nothing at launch when the app is the newest, and checks again once a day", async () => {
    vi.useFakeTimers();
    try {
      const updates = updatesWith(async () => null);
      render(<UpdateHost updates={updates} />);
      await act(async () => {});
      expect(updates.check).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("dialog")).toBeNull();
      await act(async () => void vi.advanceTimersByTime(CHECK_EVERY_MS));
      expect(updates.check).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("dialog")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says a newer version found at launch with its notes, and installs nothing until Update now", async () => {
    const update = release();
    render(<UpdateHost updates={updatesWith(async () => update)} />);
    expect(await screen.findByRole("dialog", { name: "FluoroStats 1.2.0 is available" })).toBeInTheDocument();
    expect(screen.getByText(/Faster runs\.\s+A new chart\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Later" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(update.install).not.toHaveBeenCalled();
  });

  it("shows nothing where the app cannot update itself (a browser tab)", async () => {
    render(<UpdateHost updates={null} />);
    await act(() => checkForUpdates(true, null));
    expect(useUpdateSheet.getState().shown).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows checking, then says the app is up to date with its version, when asked", async () => {
    let answer!: (u: AvailableUpdate | null) => void;
    const updates = updatesWith(async () => null);
    render(<UpdateHost updates={updates} />);
    await act(async () => {});
    vi.mocked(updates.check).mockImplementation(() => new Promise((r) => (answer = r)));
    act(() => void checkForUpdates(true, updates));
    expect(screen.getByRole("dialog", { name: "Checking for updates…" })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Checking for updates" })).toBeInTheDocument();
    await act(async () => answer(null));
    expect(screen.getByRole("dialog", { name: "You’re up to date (version 1.1.0)" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says when it is offline, and the updater's own words for another failure, only when asked", async () => {
    const updates = updatesWith(async () => {
      throw new Error("Could not fetch a valid release JSON from the remote");
    });
    render(<UpdateHost updates={updates} />);
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull(); // the launch check fails quietly
    await act(() => checkForUpdates(true, updates));
    expect(screen.getByRole("dialog", { name: "Could not check for updates" })).toHaveTextContent("Could not fetch a valid release JSON from the remote. Try again later.");
    online(false);
    await act(() => checkForUpdates(true, updates));
    expect(screen.getByRole("dialog", { name: "Could not check for updates" })).toHaveTextContent("You seem to be offline. Connect to the internet and try again.");
  });

  it("shows the download's progress, then offers to relaunch once installed", async () => {
    let finish!: () => void;
    const steps: [number, number | null][] = [
      [0, 4_000_000],
      [1_000_000, 4_000_000],
    ];
    const update = release(steps, new Promise<void>((r) => (finish = r)));
    const updates = updatesWith(async () => update);
    render(<UpdateHost updates={updates} />);
    fireEvent.click(await screen.findByRole("button", { name: "Update now" }));
    expect(screen.getByRole("dialog", { name: "Downloading FluoroStats 1.2.0…" })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Downloading FluoroStats 1.2.0" })).toHaveAttribute("aria-valuenow", "25");
    await act(async () => finish());
    expect(screen.getByRole("dialog", { name: "FluoroStats 1.2.0 is installed" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Relaunch now" }));
    expect(updates.relaunch).toHaveBeenCalledOnce();
  });

  it("says an install that failed, and keeps a closed download closed until it ends", async () => {
    let fail!: (e: Error) => void;
    const update = release([[10, null]], new Promise<void>((_, r) => (fail = r)));
    render(<UpdateHost updates={updatesWith(async () => update)} />);
    fireEvent.click(await screen.findByRole("button", { name: "Update now" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => fail(new Error("signature verification failed")));
    expect(screen.getByRole("dialog", { name: "FluoroStats 1.2.0 could not be installed" })).toHaveTextContent("signature verification failed. Try again later.");
  });
});
