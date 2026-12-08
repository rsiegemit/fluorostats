import { fireEvent, render, screen } from "@testing-library/react";
import { RECENT_KEY } from "@/features/jobs/paletteModel";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useApp } from "@/app/store";
import { Viewer } from "./Viewer";
import { DisplayPanel } from "./DisplayPanel";

const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

describe("with no stack open", () => {
  beforeEach(() => useApp.getState().openStack(null));

  it("the viewer teaches how to open one", () => {
    wrap(<Viewer />);
    expect(screen.getByText("No stack open")).toBeInTheDocument();
    expect(screen.getByText(/Open a stack from the library on the left/)).toBeInTheDocument();
  });

  it("the viewer offers the recent stacks as quick links", () => {
    localStorage.setItem(RECENT_KEY, JSON.stringify(["/data/Exp/GelMA/a.oib", "/data/Exp/Hybrid/b.oib"]));
    try {
      wrap(<Viewer />);
      expect(screen.getByRole("heading", { name: "Recent stacks" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /b\.oib/ }));
      expect(useApp.getState().stackPath).toBe("/data/Exp/Hybrid/b.oib");
    } finally {
      localStorage.removeItem(RECENT_KEY);
    }
  });

  it("the viewer shows no recent list when there is none", () => {
    wrap(<Viewer />);
    expect(screen.queryByText("Recent stacks")).not.toBeInTheDocument();
  });

  it("the display panel says what will appear", () => {
    wrap(<DisplayPanel />);
    expect(screen.getByText("Nothing to display yet")).toBeInTheDocument();
  });
});
