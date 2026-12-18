import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Job } from "@/api/types";
import { RunAgain } from "./RunAgain";

const { api } = vi.hoisted(() => ({ api: { rerunJob: vi.fn() } }));
vi.mock("@/api/client", async (orig) => ({ ...(await orig<typeof import("@/api/client")>()), api: { ...(await orig<typeof import("@/api/client")>()).api, ...api } }));

describe("Run again that does not start", () => {
  it("says why, also when what failed is not an Error", async () => {
    api.rerunJob.mockRejectedValue("the server is gone");
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <RunAgain job={{ id: "j1" } as Job} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Run again" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The run did not start again: the server is gone.");
  });
});
