import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { copiesOf, duplicateSentence, DuplicatesQuestion, type DuplicateGroup } from "./Duplicates";

const copy: DuplicateGroup = { paths: ["/d/14D/top3.oib", "/d/14D/top5.oib"], how: "copy" };
const link: DuplicateGroup = { paths: ["/d/immuno/a.oib", "/d/_linked/a.oib", "/d/_old/a.oib"], how: "link" };

describe("stacks in an experiment twice", () => {
  it("are named, how they are one, and how many copies a run would count again", () => {
    expect(duplicateSentence([copy])).toBe("top3.oib and top5.oib are byte-identical copies: the run would count the copy as further samples.");
    expect(duplicateSentence([copy, link])).toBe(
      "2 stacks are here more than once (top3.oib and top5.oib are byte-identical copies; immuno/a.oib, _linked/a.oib and _old/a.oib are one file, reached through a link): the run would count 3 copies as further samples.",
    );
    expect(copiesOf([copy, link])).toEqual(["/d/14D/top5.oib", "/d/_linked/a.oib", "/d/_old/a.oib"]);
  });

  it("says a folder found again through a link once, not stack by stack, and counts what it does not name", () => {
    const linked = Array.from({ length: 30 }, (_, i): DuplicateGroup => ({ paths: [`/d/stain 14D/s${i}.oib`, `/d/_stain/s${i}.oib`], how: "link" }));
    const copies = Array.from({ length: 4 }, (_, i): DuplicateGroup => ({ paths: [`/d/A/x${i}.oib`, `/d/A/y${i}.oib`], how: "copy" }));
    const text = duplicateSentence([...linked, ...copies]);
    expect(text).toBe(
      "34 stacks are here more than once (30 stacks of stain 14D are in _stain too, as the same files, reached through a link; x0.oib and y0.oib are byte-identical copies; x1.oib and y1.oib are byte-identical copies; and 2 more): the run would count 34 copies as further samples.",
    );
  });

  it("are asked about once: the copies left out, or kept as they are", () => {
    const onLeaveOut = vi.fn();
    const { rerender } = render(<DuplicatesQuestion groups={[copy]} onLeaveOut={onLeaveOut} />);
    fireEvent.click(screen.getByRole("button", { name: /Leave the copy out/ }));
    expect(onLeaveOut).toHaveBeenCalledWith(["/d/14D/top5.oib"]);
    fireEvent.click(screen.getByRole("button", { name: /Keep them/ }));
    expect(screen.queryByText(/byte-identical/)).toBeNull();
    rerender(<DuplicatesQuestion groups={[copy, link]} onLeaveOut={onLeaveOut} />);
    expect(screen.getByRole("button", { name: /Leave the copies out/ })).toBeTruthy(); // asked again for new ones
    rerender(<DuplicatesQuestion groups={[]} onLeaveOut={onLeaveOut} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
