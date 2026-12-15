import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/api/client";
import { OpenRunFolder } from "./OpenRunFolder";

const { api } = vi.hoisted(() => ({ api: { run: vi.fn(), files: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api: { ...(await orig<typeof import("@/api/client")>()).api, ...api } }));
// the folder chooser is the library's: here only the path form it holds is under test
vi.mock("@/features/library/FolderPicker", () => ({ FolderPicker: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

// jsdom has no <dialog> methods
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute("open");
};

const listing = (names: string[], in_run = false) => ({ path: "/d/x", parent: "/d", in_run, entries: names.map((name) => ({ name, path: `/d/x/${name}`, kind: "file" })) });

async function typeAndOpen(path: string) {
  const onOpen = vi.fn();
  render(<OpenRunFolder onOpen={onOpen} onClose={vi.fn()} />);
  await userEvent.type(screen.getByRole("textbox", { name: "Results folder path" }), path);
  await userEvent.click(screen.getByRole("button", { name: "Open" }));
  return onOpen;
}

describe("a results folder typed as a path", () => {
  beforeEach(() => {
    api.run.mockRejectedValue(new ApiError(404, "not a results folder"));
  });

  it("opens a folder of tables a script wrote, as choosing it in the list does (r29 real-data)", async () => {
    api.files.mockResolvedValue(listing(["scores.csv", "tests.tsv"]));
    const onOpen = await typeAndOpen("/d/x");
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith("/d/x"));
  });

  it("still refuses a folder with no record and no tables", async () => {
    api.files.mockResolvedValue(listing(["notes.txt"]));
    const onOpen = await typeAndOpen("/d/x");
    expect(await screen.findByRole("alert")).toHaveTextContent("is not a FluoroStats results folder");
    expect(onOpen).not.toHaveBeenCalled();
  });
});
