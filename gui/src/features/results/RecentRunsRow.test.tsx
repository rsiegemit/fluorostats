import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Job } from "@/api/types";
import { RecentRuns } from "./RecentRuns";

// the label of a job is what its test says: a title with what sets a sweep's runs apart after its last " · "
vi.mock("@/features/jobs/runLabel", async (original) => ({
  ...(await original<typeof import("@/features/jobs/runLabel")>()),
  useRunLabel: () => (job: Job) => ({ title: job.label ?? "", detail: "3 stacks" }),
}));

const TITLE = "Hydrogel permability — Dye penetration · Surface slices to normalise by 10";
const job = { id: "j1", kind: "depth", status: "succeeded", label: TITLE, source: "/data/Hydrogel", created: 1_600_000_000, started: 1_600_000_000 } as unknown as Job;

describe("a run's row on the home screen (design r6 R6-3)", () => {
  it("holds the whole title, so its button is named by all of it and its line, whatever the stylesheet cuts of it", () => {
    render(<MemoryRouter><RecentRuns jobs={[job]} /></MemoryRouter>);
    const row = screen.getByRole("button", { name: new RegExp(`^${TITLE} 3 stacks · `) });
    // the cut is the stylesheet's, to a width kept to a whole word (`useWordFitWidth`): nothing is cut from the page
    expect(row).toHaveTextContent(`${TITLE}3 stacks · `);
    expect(screen.getByTitle(TITLE)).toBeInTheDocument();
  });

  it("keeps what sets a sweep's runs apart in a box of its own, so it is never what is cut", () => {
    render(<MemoryRouter><RecentRuns jobs={[job]} /></MemoryRouter>);
    expect(screen.getByText("· Surface slices to normalise by 10").className).toMatch(/tail/);
    expect(screen.getByText("Hydrogel permability — Dye penetration").className).toMatch(/head/);
  });
});

// the room each row's name has beside what sets it apart: a sweep's runs differ in a digit of it, and were cut at different words
describe("the rows of one sweep (design final confirmation F-2)", () => {
  // the box is 500 px wide, every character 7 px: the head (36 characters) is 252 px, the tails 245 ("by 5") and 252 ("by 10")
  const HEAD = "Hydrogel permability — Dye penetrate";
  const sweep = ["10", "5", "1"].map((by, i) => ({ ...job, id: `j${i}`, label: `${HEAD} · Surface slices to normalise by ${by}`, created: 1_600_000_000 - i, started: 1_600_000_000 - i }));

  beforeEach(() => {
    Object.defineProperty(Element.prototype, "clientWidth", { configurable: true, get: () => 500 });
    vi.spyOn(window, "getComputedStyle").mockReturnValue({ fontStyle: "normal", fontWeight: "400", fontSize: "14px", fontFamily: "sans-serif" } as CSSStyleDeclaration);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ font: "", measureText: (t: string) => ({ width: t.length * 7 }) } as unknown as CanvasRenderingContext2D);
  });
  afterEach(() => {
    delete (Element.prototype as { clientWidth?: number }).clientWidth;
    vi.restoreAllMocks();
  });

  it("are all cut at the same width: the room beside the widest tail of the sweep, not each row's own", () => {
    const { container } = render(<MemoryRouter><RecentRuns jobs={sweep} /></MemoryRouter>);
    const heads = [...container.querySelectorAll<HTMLElement>("[class*=head]")];
    expect(heads).toHaveLength(3);
    // "by 10" leaves the head 248 px, which it does not fit (252): cut after "Dye", 189 px and a hair; "by 5" alone would have left 255 and cut nothing
    expect(heads.map((h) => h.style.maxWidth)).toEqual(["191px", "191px", "191px"]);
  });

  it("are cut by their own room where they share no name", () => {
    const other = { ...sweep[1]!, id: "other", label: "Gel HUVEC — Live/Dead · 4 stacks", created: 1_500_000_000, started: 1_500_000_000 };
    const { container } = render(<MemoryRouter><RecentRuns jobs={[sweep[0]!, other]} /></MemoryRouter>);
    const heads = [...container.querySelectorAll<HTMLElement>("[class*=head]")];
    // the other's head and tail both fit its row: no cap
    expect(heads.map((h) => h.style.maxWidth)).toEqual(["191px", ""]);
  });
});
