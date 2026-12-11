import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { type Draft, makeStack } from "./model";
import { DuplicatesQuestion, placeDuplicates, useDuplicateQuestion, type DuplicateGroup } from "./Duplicates";

const draftOf = (conditions: Record<string, string[]>): Draft => ({
  folder: "/d",
  control: null,
  conditions: Object.entries(conditions).map(([name, paths], i) => ({ id: `c${i}`, name, color: i, blanks: [], stacks: paths.map((p) => makeStack(p)) })),
});

const copy: DuplicateGroup = { paths: ["/d/14D/top3.oib", "/d/14D/top5.oib"], how: "copy" };
const link: DuplicateGroup = { paths: ["/d/14D/a.oib", "/d/14D/_linked/a.oib"], how: "link" };
const across: DuplicateGroup = { paths: ["/d/Gel 1D/x.oib", "/d/Gel 7D/x.oib"], how: "copy" };
const draft = draftOf({ "Gel 1D": ["/d/Gel 1D/x.oib"], "Gel 7D": ["/d/Gel 7D/x.oib"], "14D": ["/d/14D/top3.oib", "/d/14D/top5.oib", "/d/14D/a.oib", "/d/14D/_linked/a.oib"] });

describe("stacks in an experiment twice", () => {
  it("are sorted by where they sit: copies across conditions apart, by the conditions they join", () => {
    const placed = placeDuplicates([copy, link, across], draft);
    expect(placed.copies).toEqual([copy]);
    expect(placed.links).toEqual([link]);
    expect(placed.across).toEqual([{ conditions: ["Gel 1D", "Gel 7D"], how: "copy", groups: [{ group: across, at: [["/d/Gel 1D/x.oib", "Gel 1D"], ["/d/Gel 7D/x.oib", "Gel 7D"]] }] }]);
  });

  it("names every copy across conditions and lets the user keep each in one: never decided for them", () => {
    const many = Array.from({ length: 12 }, (_, i): DuplicateGroup => ({ paths: [`/d/A/s${i}.oib`, `/d/B/s${i}.oib`], how: "copy" }));
    const d = draftOf({ A: many.map((g) => g.paths[0]!), B: many.map((g) => g.paths[1]!) });
    const onLeaveOut = vi.fn();
    const { result } = renderHook(() => useDuplicateQuestion(many, d));
    render(<DuplicatesQuestion question={result.current} onLeaveOut={onLeaveOut} />);
    expect(screen.getByText("12 stacks are in both A and B, as byte-identical copies: keep each in one condition.")).toBeInTheDocument();
    // every one named, none counted away
    expect(screen.getAllByRole("listitem")).toHaveLength(12);
    expect(screen.queryByText(/more/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Keep them/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Keep in B" }));
    expect(onLeaveOut).toHaveBeenCalledWith(many.map((g) => g.paths[0]));
    expect(result.current.open).toBe(true);
  });

  it("holds the run on a blank copied into each condition and measured as a sample, until it is kept in one", () => {
    // a folder of conditions each with the same blank.tif, filled for an analysis that takes no blanks: both are samples
    const blank: DuplicateGroup = { paths: ["/d/Control/blank.tif", "/d/Treated/blank.tif"], how: "copy" };
    const filled = draftOf({ Control: ["/d/Control/blank.tif", "/d/Control/c1.tif"], Treated: ["/d/Treated/blank.tif", "/d/Treated/t1.tif"] });
    const onLeaveOut = vi.fn();
    const { result, rerender } = renderHook(({ groups, d }) => useDuplicateQuestion(groups, d), { initialProps: { groups: [blank], d: filled } });
    expect(result.current.open).toBe(true);
    render(<DuplicatesQuestion question={result.current} onLeaveOut={onLeaveOut} />);
    expect(screen.getByText("A stack is in both Control and Treated, as byte-identical copies: keep it in one condition.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Keep in Control" }));
    expect(onLeaveOut).toHaveBeenCalledWith(["/d/Treated/blank.tif"]);
    // with the copy left out the server finds no copies, and the run may start
    rerender({ groups: [], d: draftOf({ Control: ["/d/Control/blank.tif", "/d/Control/c1.tif"], Treated: ["/d/Treated/t1.tif"] }) });
    expect(result.current.open).toBe(false);
  });

  it("offers only what can run for one file reached through a link: leaving the link out", () => {
    const onLeaveOut = vi.fn();
    const { result } = renderHook(() => useDuplicateQuestion([link], draft));
    render(<DuplicatesQuestion question={result.current} onLeaveOut={onLeaveOut} />);
    expect(screen.getByText("14D/a.oib and _linked/a.oib are one file, reached through a link: a run reads each file once.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Keep/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Leave the link out" }));
    expect(onLeaveOut).toHaveBeenCalledWith(["/d/14D/_linked/a.oib"]);
  });

  it("asks once about copies within a condition, which may be kept, and asks again for new ones", () => {
    const onLeaveOut = vi.fn();
    const { result, rerender } = renderHook(({ groups }) => useDuplicateQuestion(groups, draft), { initialProps: { groups: [copy] } });
    expect(result.current.open).toBe(true);
    const view = render(<DuplicatesQuestion question={result.current} onLeaveOut={onLeaveOut} />);
    expect(screen.getByText("top3.oib and top5.oib are byte-identical copies: the run would count the copy as a further sample.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Leave the copy out" }));
    expect(onLeaveOut).toHaveBeenCalledWith(["/d/14D/top5.oib"]);
    act(() => result.current.keep());
    expect(result.current.open).toBe(false);
    view.rerender(<DuplicatesQuestion question={result.current} onLeaveOut={onLeaveOut} />);
    expect(screen.queryByText(/byte-identical/)).toBeNull();
    rerender({ groups: [copy, { paths: ["/d/14D/top3.oib", "/d/14D/top9.oib"], how: "copy" }] });
    expect(result.current.open).toBe(true);
    rerender({ groups: [] });
    expect(result.current.open).toBe(false);
  });

  it("leaves the copies of a condition out together, the first of each kept", () => {
    const two: DuplicateGroup[] = [copy, { paths: ["/d/14D/b1.oib", "/d/14D/b2.oib", "/d/14D/b3.oib"], how: "copy" }];
    const onLeaveOut = vi.fn();
    const { result } = renderHook(() => useDuplicateQuestion(two, draft));
    render(<DuplicatesQuestion question={result.current} onLeaveOut={onLeaveOut} />);
    expect(screen.getByText("3 stacks are byte-identical copies of others in their condition: the run would count them as further samples.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Leave the 3 copies out" }));
    expect(onLeaveOut).toHaveBeenCalledWith(["/d/14D/top5.oib", "/d/14D/b2.oib", "/d/14D/b3.oib"]);
  });
});
