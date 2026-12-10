import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { copiesOf, duplicateSentence, DuplicatesQuestion, type DuplicateGroup } from "./Duplicates";

const copy: DuplicateGroup = { paths: ["/d/14D/top3.oib", "/d/14D/top5.oib"], how: "copy" };
const link: DuplicateGroup = { paths: ["/d/immuno/a.oib", "/d/_linked/a.oib", "/d/_old/a.oib"], how: "link" };

describe("stacks in an experiment twice", () => {
  it("are named, how they are one, and how many copies a run would count again", () => {
    expect(duplicateSentence([copy])).toBe("top3.oib and top5.oib are byte-identical copies: the run would count the copy as further samples.");
    expect(duplicateSentence([copy, link])).toBe(
      "2 stacks are here more than once (top3.oib and top5.oib are byte-identical copies; a.oib, a.oib and a.oib are one file, reached through a link): the run would count 3 copies as further samples.",
    );
    expect(copiesOf([copy, link])).toEqual(["/d/14D/top5.oib", "/d/_linked/a.oib", "/d/_old/a.oib"]);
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
