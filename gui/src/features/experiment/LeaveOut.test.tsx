import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Announcer } from "@/components";
import { leftOutNames, LeftOutList, UndoBar, useLeaveOut } from "./LeaveOut";
import { DUPLICATE_WHY, unusableWhy, useLeaveOutFiles } from "./useStackChecks";
import type { Draft, DraftStack, LeftOutStack } from "./draft";

const draft = {
  conditions: [{ id: "c", name: "A", stacks: [{ id: "s1", path: "/d/A/a1.tif" }, { id: "s2", path: "/d/A/a2.tif" }], blanks: [] }],
} as unknown as Draft;

afterEach(() => vi.useRealTimers());

describe("leaving stacks out", () => {
  it("removes them at once, names what went, and Undo loads the draft as it was", () => {
    const dispatch = vi.fn();
    const { result } = renderHook(() => useLeaveOut(draft, dispatch));
    act(() => result.current.leaveOut(["s1"]));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "removeStacks", stackIds: ["s1"] });
    expect(result.current.undo).toBe("a1 left out");
    act(() => result.current.restore());
    expect(dispatch).toHaveBeenLastCalledWith({ type: "load", draft });
    expect(result.current.undo).toBeNull();
  });

  it("says what it left out in the run's own noun, never 'stacks' for images (r21 N12)", () => {
    const { result } = renderHook(() => useLeaveOut(draft, vi.fn(), "image"));
    act(() => result.current.leaveOut(["s1", "s2"]));
    expect(result.current.undo).toBe("2 images left out");
  });

  it("keeps the files of a removed condition that could not be read on the record as left out, with why (r21 N12)", () => {
    const dispatch = vi.fn();
    const unusable = new Map([["/d/A/a2.tif", "could not be read: not a TIFF file"]]);
    const { result } = renderHook(() => useLeaveOut(draft, dispatch, "image", unusable));
    act(() => result.current.removeCondition("c"));
    expect(dispatch.mock.calls.map((c) => c[0])).toEqual([
      { type: "removeStacks", stackIds: ["s2"], why: { s2: "could not be read: not a TIFF file" } },
      { type: "removeCondition", id: "c" },
    ]);
    expect(result.current.undo).toBe("A removed, with its 2 images");
  });

  // r31 real-data N-1: a left-out link read as the kept stack of the same name in another condition
  it("names a left-out stack with its folder when a stack kept in the run has its name, and alone when none has", () => {
    const left = (path: string) => ({ stack: { id: path, path }, from: null }) as unknown as LeftOutStack;
    const kept = [{ id: "k", path: "/d/immuno top/top2.oib" }] as unknown as DraftStack[];
    expect(leftOutNames([left("/d/gel top/top2.oib"), left("/d/gel top/top3.oib")], kept)).toEqual(["gel top/top2.oib", "top3"]);
    expect(leftOutNames([left("/d/gel top/top2.oib")])).toEqual(["top2"]);
  });

  it("says the Undo aloud, and lands focus on the stack that came back (r13 a11y L3)", async () => {
    render(
      <>
        <Announcer />
        <div data-stack="s1">
          <div role="button" tabIndex={0}>
            a1
          </div>
        </div>
      </>,
    );
    const { result } = renderHook(() => useLeaveOut(draft, vi.fn()));
    act(() => result.current.leaveOut(["s1"]));
    act(() => result.current.restore());
    expect(await screen.findByText("Undone: a1 left out")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "a1" })).toHaveFocus());
  });

  it("passes on why a step left them out, one reason for all or one per stack", () => {
    const dispatch = vi.fn();
    const { result } = renderHook(() => useLeaveOut(draft, dispatch));
    act(() => result.current.leaveOut(["s1", "s2"], "no live or dead dye in its channel names"));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "removeStacks", stackIds: ["s1", "s2"], why: { s1: "no live or dead dye in its channel names", s2: "no live or dead dye in its channel names" } });
    act(() => result.current.leaveOut(["s1"], { s1: "could not be read: empty file" }));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "removeStacks", stackIds: ["s1"], why: { s1: "could not be read: empty file" } });
  });

  it("leaves out the stacks that cannot be used each with its own reason, and copies of others", () => {
    const leaveOut = vi.fn();
    const unreadable = new Map([
      ["/d/A/a1.tif", "ValueError: not a TIFF file."],
      ["/d/A/a2.tif", "a 2D image"],
    ]);
    const { result } = renderHook(() => useLeaveOutFiles(draft, leaveOut, unreadable, new Set(["/d/A/a2.tif"])));
    act(() => result.current.leaveOutUnreadable(["s1", "s2"]));
    expect(leaveOut).toHaveBeenLastCalledWith(["s1", "s2"], { s1: "could not be read: not a TIFF file", s2: "could not be measured: a 2D image" });
    // the sheet's "Leave it out" goes this way for every stack: one that can be read is left out by choice, with no reason (r14 walk-3 R14-3)
    const { result: one } = renderHook(() => useLeaveOutFiles(draft, leaveOut, new Map([["/d/A/a1.tif", "not a TIFF file"]])));
    act(() => one.current.leaveOutUnreadable(["s1", "s2"]));
    expect(leaveOut).toHaveBeenLastCalledWith(["s1", "s2"], { s1: "could not be read: not a TIFF file" });
    act(() => result.current.leaveOutPaths(["/d/A/a2.tif"], DUPLICATE_WHY));
    expect(leaveOut).toHaveBeenLastCalledWith(["s2"], { s2: "duplicating a stack kept in the run" });
    // stacks left out at the z-step question carry that reason, never the copies' (r38 synthetic N1)
    act(() => result.current.leaveOutPaths(["/d/A/a2.tif"], "no z-step recorded or given"));
    expect(leaveOut).toHaveBeenLastCalledWith(["s2"], { s2: "no z-step recorded or given" });
    expect(unusableWhy("empty", false)).toBe("could not be read: empty");
  });

  it("counts several, ignores unknown ids, and stops offering Undo after a while", () => {
    vi.useFakeTimers();
    const dispatch = vi.fn();
    const { result } = renderHook(() => useLeaveOut(draft, dispatch));
    act(() => result.current.leaveOut(["nope"]));
    expect(dispatch).not.toHaveBeenCalled();
    act(() => result.current.leaveOut(["s1", "s2"]));
    expect(result.current.undo).toBe("2 stacks left out");
    act(() => vi.advanceTimersByTime(10_000));
    expect(result.current.undo).toBeNull();
    act(() => result.current.leaveOut(["s2"]));
    act(() => result.current.dismiss());
    expect(result.current.undo).toBeNull();
  });
});

describe("removing a condition", () => {
  // jsdom is not a Mac: the command key is Ctrl
  const undoKey = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true }));

  it("removes it at once with an Undo, as leaving a stack out does, and the undo key brings it back", () => {
    const dispatch = vi.fn();
    const { result } = renderHook(() => useLeaveOut(draft, dispatch));
    act(() => result.current.removeCondition("c"));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "removeCondition", id: "c" });
    expect(result.current.undo).toBe("A removed, with its 2 stacks");
    act(undoKey);
    expect(dispatch).toHaveBeenLastCalledWith({ type: "load", draft });
    expect(result.current.undo).toBeNull();
  });

  it("removes several in one step, the Undo naming how many and bringing back every one", () => {
    const dispatch = vi.fn();
    const three = { conditions: ["a", "b", "c"].map((id) => ({ id, name: id.toUpperCase(), stacks: [], blanks: [] })) } as unknown as Draft;
    const { result } = renderHook(() => useLeaveOut(three, dispatch));
    act(() => result.current.removeConditions(["a", "b", "c"]));
    expect(dispatch.mock.calls.map((c) => c[0])).toEqual(["a", "b", "c"].map((id) => ({ type: "removeCondition", id })));
    expect(result.current.undo).toBe("3 conditions removed");
    act(() => result.current.restore());
    expect(dispatch).toHaveBeenLastCalledWith({ type: "load", draft: three });
  });

  it("ignores an unknown condition, and the undo key does nothing with nothing to undo", () => {
    const dispatch = vi.fn();
    const { result } = renderHook(() => useLeaveOut(draft, dispatch));
    act(() => result.current.removeCondition("nope"));
    act(undoKey);
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe("putting a left-out stack back", () => {
  const out = {
    conditions: [
      { id: "c", name: "A", stacks: [], blanks: [] },
      { id: "d", name: "B", stacks: [], blanks: [] },
    ],
    leftOutStacks: [
      { stack: { id: "s1", path: "/d/B/b1.tif" }, from: "gone", fromName: "B" },
      { stack: { id: "s2", path: "/d/blank.tif" }, from: null },
    ],
  } as unknown as Draft;

  it("puts it back with an Undo, as leaving it out does", () => {
    const dispatch = vi.fn();
    const { result } = renderHook(() => useLeaveOut(out, dispatch));
    act(() => result.current.putBack("/d/B/b1.tif"));
    expect(dispatch).toHaveBeenLastCalledWith({ type: "restoreStack", path: "/d/B/b1.tif" });
    expect(result.current.undo).toBe("b1 put back in B");
    act(() => result.current.restore());
    expect(dispatch).toHaveBeenLastCalledWith({ type: "load", draft: out });
  });

  it("names the condition it goes back to by name, and asks where for a stack of no condition", () => {
    render(<LeftOutList draft={out} onPutBack={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Put back b1 in B" })).toBeInTheDocument();
    expect(screen.getByText("not in any condition")).toBeInTheDocument();
    expect(screen.queryByText(/from A/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Put in a condition: blank" })).toBeInTheDocument();
  });

  it("puts a stack of no condition in the one chosen", () => {
    const onPutBack = vi.fn();
    render(<LeftOutList draft={out} onPutBack={onPutBack} />);
    fireEvent.click(screen.getByRole("button", { name: "Put in a condition: blank" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "B" }));
    expect(onPutBack).toHaveBeenCalledWith("/d/blank.tif", "d");
  });

  it("keeps the extension of left-out files whose names would otherwise read alike (r29 real-data N-1)", () => {
    const same = {
      conditions: [{ id: "c", name: "A", stacks: [], blanks: [] }],
      leftOutStacks: [
        { stack: { id: "s1", path: "/d/pic.jpg" }, from: null },
        { stack: { id: "s2", path: "/d/pic.png" }, from: null },
        { stack: { id: "s3", path: "/d/other.png" }, from: null },
      ],
    } as unknown as Draft;
    const dispatch = vi.fn();
    render(<LeftOutList draft={same} onPutBack={vi.fn()} />);
    expect(screen.getAllByText(/^(pic\.jpg|pic\.png|other)$/).map((e) => e.textContent)).toEqual(["pic.jpg", "pic.png", "other"]);
    expect(screen.getByRole("button", { name: "Put in a condition: pic.png" })).toBeInTheDocument();
    const { result } = renderHook(() => useLeaveOut(same, dispatch));
    act(() => result.current.putBack("/d/pic.png", "c"));
    expect(result.current.undo).toBe("pic.png put back in A");
  });

  it("says why the fill or a check left a stack out, as the run's record will", () => {
    render(<LeftOutList draft={{ ...out, leftOutWhy: { "/d/blank.tif": "a copy of sample 1.tif, which is measured instead" } }} onPutBack={vi.fn()} />);
    expect(screen.getByText("not in any condition · a copy of sample 1.tif, which is measured instead")).toBeInTheDocument();
    expect(screen.getByText("from B")).toBeInTheDocument();
  });
});

describe("the undo bar", () => {
  it("announces only its words; Undo and Dismiss sit beside the status, not in it", () => {
    const onUndo = vi.fn();
    render(<UndoBar text="a1 left out" onUndo={onUndo} onDismiss={vi.fn()} />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent(/^a1 left out$/);
    expect(status.querySelector("button")).toBeNull();
    fireEvent.click(screen.getByRole("group", { name: "a1 left out" }).querySelector("button")!);
    expect(onUndo).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
  });
});
