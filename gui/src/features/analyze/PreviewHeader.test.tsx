import { fireEvent, render, screen } from "@testing-library/react";
import { api } from "@/api/client";
import { previewErrorText } from "./errors";
import { PreviewHeader } from "./PreviewHeader";
import type { usePreview } from "./usePreview";

const preview = (computing: boolean) => ({ result: null, computing, startedAt: null, expected: null, timed: false, update: () => {} }) as unknown as ReturnType<typeof usePreview>;

describe("a preview that failed (r14 walk-3 L-k)", () => {
  it("says why once, with no row of numbers it has none of", () => {
    render(<PreviewHeader id="viability" preview={preview(false)} error={{ message: "No live or dead dye in this stack's channels.", fix: "Choose the channels." }} paused={null} change={null} />);
    expect(document.body.textContent).toContain("No live or dead dye in this stack's channels.");
    expect(screen.queryByRole("definition")).toBeNull();
    expect(screen.queryByText(/Not measured/)).toBeNull();
  });

  it("shows placeholders, never 'Not measured', while a folder listing is still awaited (r37 desktop-window N1)", () => {
    render(<PreviewHeader id="viability" preview={preview(false)} error={null} paused="Waiting for macOS to let FluoroStats read this folder…" change={null} />);
    expect(screen.getByText("Waiting for macOS to let FluoroStats read this folder…")).toBeInTheDocument();
    expect(screen.queryByText(/Not measured/)).toBeNull();
  });

  it("shows the numbers again while the next preview computes", () => {
    render(<PreviewHeader id="viability" preview={preview(true)} error={null} paused={null} change={null} />);
    expect(screen.getByLabelText("Live results")).toBeInTheDocument();
  });
});

describe("a preview the server failed on with no words of its own (R4-1)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("says what failed and what to try in a sentence, the status line only under Details", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Internal Server Error", { status: 500, statusText: "Internal Server Error" })));
    const err = await api.previewEstimate("quant3d", "/d/a.tif").catch((e: unknown) => e);
    const text = previewErrorText(err, [], ["/d/a.tif"]);
    expect(`${text.message} ${text.fix}`).not.toMatch(/\b500\b|Internal Server Error/);
    expect(text.message).toMatch(/error of its own, not one in your data or settings/);
    render(<PreviewHeader id="quant3d" preview={preview(false)} error={text} paused={null} change={null} />);
    expect(screen.getByRole("alert").textContent).not.toMatch(/500 Internal Server Error/);
    fireEvent.click(screen.getByText("Details"));
    expect(screen.getByText("500 Internal Server Error")).toBeVisible();
  });

  it("never puts a bare status line in any refusal's message", async () => {
    for (const [status, statusText] of [[404, "Not Found"], [413, "Payload Too Large"], [502, "Bad Gateway"], [400, "Bad Request"]] as const) {
      vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status, statusText })));
      const err = (await api.previewEstimate("quant3d", "/d/a.tif").catch((e: unknown) => e)) as Error;
      expect(err.message).not.toMatch(new RegExp(`\\b${status}\\b|${statusText}`));
      expect((err as unknown as { statusLine: string }).statusLine).toBe(`${status} ${statusText}`);
    }
  });
});
