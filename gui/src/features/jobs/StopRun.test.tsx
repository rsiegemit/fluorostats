import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { host } from "@/lib/host";
import { STOP_QUESTION, StopRun } from "./StopRun";

afterEach(() => vi.restoreAllMocks());

describe("Stop", () => {
  it("in a browser asks in place, Keep running focused, and stops only on Stop the run", async () => {
    const onStop = vi.fn();
    render(<StopRun onStop={onStop} />);
    await userEvent.click(screen.getByRole("button", { name: "Stop the run" }));
    const ask = screen.getByRole("group", { name: "Stop the run?" });
    expect(ask).toHaveTextContent(STOP_QUESTION.message);
    expect(screen.getByRole("button", { name: "Keep running" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
    expect(onStop).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Stop the run" }));
    await userEvent.click(screen.getByRole("button", { name: "Keep running" }));
    expect(onStop).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Stop the run" }));
    await userEvent.click(screen.getByRole("button", { name: "Stop the run" }));
    expect(onStop).toHaveBeenCalledOnce();
  });

  it("in the app asks in the system's sheet, and stops only on its yes", async () => {
    const confirm = vi.spyOn(host, "confirm").mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const onStop = vi.fn();
    render(<StopRun onStop={onStop} label="Stop" size="sm" />);
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(confirm).toHaveBeenCalledWith(STOP_QUESTION);
    expect(onStop).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onStop).toHaveBeenCalledOnce();
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
  });
});
