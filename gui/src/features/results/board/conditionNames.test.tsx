// r14 desktop L3: the results list names a run's conditions without the start they all share, and the cards' sentences
// say each one alike; the dots, samples and every export keep the names whole.

import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Contrast, MetricSpec, StripGroup } from "../summaryModel";
import { conditionNamer, listNames, listedAs } from "./conditionNames";
import { ResultList } from "./ResultList";
import { ResultPanel } from "./ResultPanel";
import type { Board } from "./useBoard";

// The dots need a laid-out width (jsdom has none): stand in for them, noting the conditions they are given; and for the run's catalog.
const { drawn } = vi.hoisted(() => ({ drawn: [] as string[][] }));
vi.mock("./JournalDots", () => ({
  JournalDots: ({ groups }: { groups: { name: string }[] }) => {
    drawn.push(groups.map((g) => g.name));
    return <svg role="img" aria-label="Dots per condition" />;
  },
}));
vi.mock("@/api/hooks", async (orig) => ({ ...(await orig<typeof import("@/api/hooks")>()), useAnalyses: () => ({ data: undefined }), useJobs: () => ({ data: [] }), useRuns: () => [] }));

const SOFT = "_stain_14D › Soft gel 14D stain middle";
const STIFF = "_stain_14D › Stiff gel 14D stain middle";

describe("listNames", () => {
  it("leaves out the start every name shares, cut back to a break so no word is split", () => {
    expect(listNames([SOFT, STIFF])).toEqual(["Soft gel 14D stain middle", "Stiff gel 14D stain middle"]);
    expect(listNames(["Gel A day early", "Gel A day mid", "Gel A day late"])).toEqual(["early", "mid", "late"]);
    // "Sti" is shared by both, but not a word
    expect(listNames(["Gel Stiff", "Gel Still"])).toEqual(["Stiff", "Still"]);
  });

  it("leaves names with no shared start as they are", () => {
    expect(listNames(["Control", "Treated", "Mixed"])).toEqual(["Control", "Treated", "Mixed"]);
    expect(listNames(["Gel A", "Hollow B"])).toEqual(["Gel A", "Hollow B"]);
  });

  it("leaves one condition, or none, as it is", () => {
    expect(listNames([SOFT])).toEqual([SOFT]);
    expect(listNames([])).toEqual([]);
  });

  it("keeps every name whole when the shared start would leave one empty", () => {
    expect(listNames(["Gel ›", "Gel › "])).toEqual(["Gel ›", "Gel › "]);
    expect(listNames(["Gel", "Gel › Soft"])).toEqual(["Gel", "Gel › Soft"]);
  });

  it("keeps every name whole when it would leave one with only punctuation or space, or only numbers", () => {
    expect(listNames(["Gel ★", "Gel ♦"])).toEqual(["Gel ★", "Gel ♦"]);
    expect(listNames(["Gel …", "Gel … (2)"])).toEqual(["Gel …", "Gel … (2)"]);
    // never "Higher in condition 5" beside a chart saying "Day 5"
    expect(listNames(["Day 1", "Day 5"])).toEqual(["Day 1", "Day 5"]);
    expect(listNames(["Day 1", "Day 5 rep"])).toEqual(["Day 1", "Day 5 rep"]);
  });

  it("reads names in any script", () => {
    expect(listNames(["Δ-gel › Soft", "Δ-gel › Stiff"])).toEqual(["Soft", "Stiff"]);
    expect(listNames(["凝胶 › 软", "凝胶 › 硬"])).toEqual(["软", "硬"]);
    expect(listNames(["مجموعة › أ", "مجموعة › ب"])).toEqual(["أ", "ب"]);
    expect(listNames(["🧪 › Soft", "🧪 › Stiff"])).toEqual(["Soft", "Stiff"]);
    // no break inside a shared run of ideographs or accented letters: nothing is cut
    expect(listNames(["凝胶软", "凝胶硬"])).toEqual(["凝胶软", "凝胶硬"]);
    expect(listNames(["Café Δx", "Café Δy"])).toEqual(["Δx", "Δy"]);
    // a shared start that leaves only digits is kept, whatever the script
    expect(listNames(["Café 1", "Café 2"])).toEqual(["Café 1", "Café 2"]);
    expect(listNames(["Группа ١", "Группа ٢"])).toEqual(["Группа ١", "Группа ٢"]);
  });
});

describe("conditionNamer", () => {
  it("names each condition as the list does, and any other name as it is", () => {
    const as = conditionNamer([{ name: SOFT }, { name: STIFF }]);
    expect(as(STIFF)).toBe("Stiff gel 14D stain middle");
    expect(as("someone else")).toBe("someone else");
  });

  it("keeps names whole that would read alike, as tests and the control are matched to conditions by name", () => {
    const as = conditionNamer([{ name: "G A" }, { name: "G  A" }]);
    expect([as("G A"), as("G  A")]).toEqual(["G A", "G  A"]);
  });
});

describe("listedAs", () => {
  const group = (name: string): StripGroup => ({ name, n: 3 }) as StripGroup;
  const test = (a: string, b: string): Contrast => ({ metric: "m", window: "", a, b, nA: 3, nB: 3, p: 0.1, q: 0.1, delta: 1, test: "", correction: "", reason: "" });

  it("names the groups, the tests' two conditions and the control alike, and changes nothing it is given", () => {
    const groups = [group(SOFT), group(STIFF)];
    const tests = [test(STIFF, SOFT)];
    const listed = listedAs(groups, tests, STIFF);
    expect(listed.groups.map((g) => g.name)).toEqual(["Soft gel 14D stain middle", "Stiff gel 14D stain middle"]);
    expect(listed.tests.map((t) => [t.a, t.b])).toEqual([["Stiff gel 14D stain middle", "Soft gel 14D stain middle"]]);
    expect(listed.control).toBe("Stiff gel 14D stain middle");
    expect(groups.map((g) => g.name)).toEqual([SOFT, STIFF]);
    expect(tests[0]!.a).toBe(STIFF);
    expect(listedAs(groups).control).toBeNull();
  });

  it("changes no name of a run whose conditions share no start", () => {
    const listed = listedAs([group("Control"), group("Treated")], [test("Treated", "Control")], "Control");
    expect(listed.groups.map((g) => g.name)).toEqual(["Control", "Treated"]);
    expect([listed.tests[0]!.a, listed.tests[0]!.b, listed.control]).toEqual(["Treated", "Control", "Control"]);
  });
});

const metric = (column: string, label: string): MetricSpec => ({ column, label, unit: "", format: "number", help: "" }) as MetricSpec;
const SHARE = metric("volume_fraction", "Share of gel volume");

const group = (name: string, values: number[]): StripGroup =>
  ({ name, series: 0, points: values.map((value, i) => ({ label: `${name} ${i + 1}`, value, aux: false })), mean: values.reduce((a, v) => a + v, 0) / values.length, n: values.length, nPrimary: values.length, nAux: 0, missing: 0 }) as unknown as StripGroup;
const contrast = (a: string, b: string): Contrast => ({ metric: SHARE.column, window: "", a, b, nA: 3, nB: 3, p: 0.01, q: 0.01, delta: 1, test: "", correction: "", reason: "" });

/** One board for the list and the panel to read, as the run's own. */
function board(groups: StripGroup[], over: Partial<Board> = {}): Board {
  const tests = groups.length > 1 ? [contrast(groups[1]!.name, groups[0]!.name)] : [];
  return {
    shown: [SHARE],
    all: [SHARE],
    open: null,
    figure: null,
    control: null,
    spec: { labelColumn: "label" },
    run: { path: "/run", config: {} },
    table: { columns: [], rows: [] },
    stacks: new Map(),
    tests,
    groupsOf: () => groups,
    testsOf: () => tests,
    omnibusOf: () => undefined,
    testedNames: [],
    toggle: vi.fn(),
    resetMeasures: vi.fn(),
    setOpen: vi.fn(),
    setFigure: vi.fn(),
    ...over,
  } as unknown as Board;
}

const leadOf = () => screen.getByRole("region", { name: /Share of gel volume/ }).querySelector("p")!;

describe("a card's sentences", () => {
  const soft = group(SOFT, [1, 2, 3]);
  const stiff = group(STIFF, [7, 8, 9]);

  it("name the conditions as the results list does, with every name whole on hover", () => {
    render(<ResultPanel board={board([soft, stiff])} metric={SHARE} />, { wrapper: MemoryRouter });
    const lead = leadOf();
    expect(lead.textContent).toMatch(/^Stiff gel 14D stain middle higher · /);
    expect(lead.textContent).not.toContain("_stain_14D");
    // the statistics of the pair, then the names in full, one a line
    expect(lead.getAttribute("title")).toMatch(/^Stiff gel 14D stain middle vs Soft gel 14D stain middle · δ /);
    expect(lead.getAttribute("title")).toMatch(new RegExp(`\\n${SOFT}\\n${STIFF}$`));
  });

  it("read as the results list reads them: a condition is the same words in both", () => {
    const b = board([soft, stiff]);
    const { unmount } = render(<ResultList board={b} onShow={vi.fn()} />);
    const gist = within(screen.getByRole("button", { name: /^Share of gel volume/ })).getByText(/^Higher in /).textContent!;
    unmount();
    render(<ResultPanel board={b} metric={SHARE} />, { wrapper: MemoryRouter });
    // the list's row also says the effect, out of sight
    expect(gist).toMatch(/^Higher in Stiff gel 14D stain middle/);
    expect(leadOf().textContent).toMatch(/^Stiff gel 14D stain middle higher/);
  });

  it("leave the dots, which keep every name whole", () => {
    render(<ResultPanel board={board([soft, stiff])} metric={SHARE} />, { wrapper: MemoryRouter });
    expect(drawn.at(-1)).toEqual([SOFT, STIFF]);
  });

  it("are the conditions' own names when none starts alike, a name whole, and a start kept that would leave only numbers", () => {
    const { unmount } = render(<ResultPanel board={board([group("Control", [1, 2, 3]), group("Treated", [7, 8, 9])])} metric={SHARE} />, { wrapper: MemoryRouter });
    expect(leadOf().textContent).toMatch(/^Treated higher · /);
    expect(leadOf().getAttribute("title")).not.toContain("\n");
    unmount();
    const days = [group("Day 1", [1, 2, 3]), group("Day 5", [7, 8, 9])];
    render(<ResultPanel board={board(days)} metric={SHARE} />, { wrapper: MemoryRouter });
    expect(leadOf().textContent).toMatch(/^Day 5 higher · /);
  });

  it("are the one condition's name as it is", () => {
    render(<ResultPanel board={board([soft])} metric={SHARE} />, { wrapper: MemoryRouter });
    expect(leadOf().textContent).toMatch(/^Mean 2\.00 in _stain_14D › Soft gel 14D stain middle, from 3 samples/);
  });
});

describe("Compare, opened on a card", () => {
  const mixed = group("_stain_14D › Mixed gel 14D stain middle", [4, 5, 6]);
  const groups = [group(SOFT, [1, 2, 3]), group(STIFF, [7, 8, 9]), mixed];
  const tests = [contrast(STIFF, SOFT), contrast(mixed.name, SOFT), contrast(STIFF, mixed.name)];
  const family = { n: 3, ofRun: true };
  const open = () => board(groups, { open: { column: SHARE.column, tool: "compare" }, tests, testsOf: () => tests, familyOf: () => family, pairOf: () => ({ a: STIFF, b: SOFT }), setPair: vi.fn() } as Partial<Board>);

  it("words its verdict and its other pairs as the list does, the pickers and the dots keeping the names whole", () => {
    render(<ResultPanel board={open()} metric={SHARE} />, { wrapper: MemoryRouter });
    const verdict = document.querySelector("p[class*='verdict']")!;
    expect(verdict.textContent).toContain("Stiff gel 14D stain middle");
    expect(verdict.textContent).not.toContain("_stain_14D");
    const others = screen.getByRole("heading", { name: "The other pairs, strongest first" }).parentElement!;
    const row = within(others).getAllByRole("button")[0]!;
    expect(row.getAttribute("aria-label")).toMatch(/^Compare (Mixed|Stiff) gel 14D stain middle with (Soft|Mixed) gel 14D stain middle: /);
    expect(row.getAttribute("title")).toContain("_stain_14D › ");
    // each dot sits with its own name (one box that does not break between them), the "and" between the two boxes
    const names = row.querySelectorAll("[class*='pairName']:not([class*='pairNames'])");
    expect(names).toHaveLength(2);
    for (const name of names) expect(name.querySelector("[class*='dot']")).not.toBeNull();
    // a condition is whole where it is chosen, and a long one cut in its menu is whole in its title
    const [picker] = screen.getAllByRole("combobox");
    expect(picker).toHaveValue(STIFF);
    expect(picker).toHaveAttribute("title", STIFF);
    expect(within(picker!).getByRole("option", { name: SOFT })).toBeInTheDocument();
    expect(drawn.at(-1)).toEqual(groups.map((g) => g.name));
  });
});

beforeEach(() => {
  drawn.length = 0;
  // a tool opened in place scrolls itself into view, which jsdom does not lay out
  Element.prototype.scrollIntoView = vi.fn();
});
