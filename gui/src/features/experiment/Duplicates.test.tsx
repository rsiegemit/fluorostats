import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { makeStack } from "./model";
import { acrossText, DuplicatesQuestion, placeDuplicates, useDuplicateQuestion, type DuplicateGroup } from "./Duplicates";
import type { Draft } from "./draft";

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
    expect(screen.getByText("12 images are each filed under A and B: at least one of these labels is probably wrong. Check before choosing the condition they stay in.")).toBeInTheDocument();
    // every one named on request, none counted away
    expect(screen.getByText("Show the 12 images")).toBeInTheDocument();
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
    expect(screen.getByText("The same image is filed under Control and Treated: at least one of these labels is probably wrong. Check before choosing the condition it stays in.")).toBeInTheDocument();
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

  it("counts an image filed under four conditions once, names every condition, and lists its files on request", () => {
    const four: DuplicateGroup = { paths: ["/d/A/s.oib", "/d/B/s.oib", "/d/C/s.oib", "/d/D/s.oib"], how: "copy" };
    const d = draftOf({ A: ["/d/A/s.oib"], B: ["/d/B/s.oib"], C: ["/d/C/s.oib"], D: ["/d/D/s.oib"] });
    const onLeaveOut = vi.fn();
    const { result } = renderHook(() => useDuplicateQuestion([four], d));
    render(<DuplicatesQuestion question={result.current} onLeaveOut={onLeaveOut} />);
    expect(screen.getByText("The same image is filed under A, B, C and D: at least one of these labels is probably wrong. Check before choosing the condition it stays in.")).toBeInTheDocument();
    expect(screen.queryByText(/in both/)).toBeNull();
    // one decision for the image, not one per file
    expect(screen.getAllByRole("button", { name: /^Keep in / })).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "Keep in C" }));
    expect(onLeaveOut).toHaveBeenCalledWith(["/d/A/s.oib", "/d/B/s.oib", "/d/D/s.oib"]);
  });

  it("answers every link across conditions at once when the server says where each file lives", () => {
    const links: DuplicateGroup[] = [
      { paths: ["/d/A/a.oib", "/d/B/_new/a.oib"], how: "link", real: "/d/A/a.oib" },
      { paths: ["/d/C/_new/c.oib", "/d/C2/c.oib"], how: "link", real: "/d/C2/c.oib" },
      { paths: ["/d/D/_new/e.oib", "/d/A/e.oib"], how: "link", real: "/d/A/e.oib" },
    ];
    const copyAcross: DuplicateGroup = { paths: ["/d/A/x.oib", "/d/D/x.oib"], how: "copy" };
    const d = draftOf({ A: ["/d/A/a.oib", "/d/A/e.oib", "/d/A/x.oib"], B: ["/d/B/_new/a.oib"], C: ["/d/C/_new/c.oib"], C2: ["/d/C2/c.oib"], D: ["/d/D/_new/e.oib", "/d/D/x.oib"] });
    const onLeaveOut = vi.fn();
    const { result } = renderHook(() => useDuplicateQuestion([...links, copyAcross], d));
    render(<DuplicatesQuestion question={result.current} onLeaveOut={onLeaveOut} />);
    // three pairs of conditions, one question for their links, and the copy still asked on its own
    expect(screen.getByText("3 files are also in another condition through a link: a run reads each file once.")).toBeInTheDocument();
    expect(screen.queryByText(/through a link: a run reads each file once, so keep/)).toBeNull();
    expect(screen.getByText(/The same image is filed under A and D/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Keep each where the file actually lives" }));
    expect(onLeaveOut).toHaveBeenCalledWith(["/d/B/_new/a.oib", "/d/C/_new/c.oib", "/d/D/_new/e.oib"]);
  });

  it("asks link by link across conditions while the server cannot say where a file lives", () => {
    const bucket = { conditions: ["A", "B", "C"], how: "link" as const, groups: [{ group: { paths: ["/a", "/b", "/c"], how: "link" as const }, at: [] as [string, string][] }] };
    expect(acrossText(bucket)).toBe("A file is in A, B and C through a link: a run reads each file once, so keep it in one condition.");
    const d = draftOf({ A: ["/d/A/a.oib"], B: ["/d/B/a.oib"] });
    const { result } = renderHook(() => useDuplicateQuestion([{ paths: ["/d/A/a.oib", "/d/B/a.oib"], how: "link" }], d));
    render(<DuplicatesQuestion question={result.current} onLeaveOut={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Keep each where the file actually lives" })).toBeNull();
    expect(screen.getByRole("button", { name: "Keep in B" })).toBeInTheDocument();
  });
});
