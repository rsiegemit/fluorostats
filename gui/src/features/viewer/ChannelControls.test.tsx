import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ChannelInfo } from "@/api/types";
import { useApp, type ChannelDisplay } from "@/app/store";
import { ChannelControls } from "./ChannelControls";

const INFO = { index: 0, name: "Alexa 488", display_min: 0, display_max: 255 } as unknown as ChannelInfo;
const DISPLAY: ChannelDisplay = { visible: true, color: "green", min: 0, max: 255, gamma: 1 } as ChannelDisplay;

describe("a channel's colour", () => {
  it("is one swatch that opens the palette, and closes on a choice", () => {
    const update = vi.fn();
    useApp.setState({ updateChannel: update });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ChannelControls path="/a.tif" info={INFO} display={DISPLAY} />
      </QueryClientProvider>,
    );
    expect(screen.queryByRole("radiogroup", { name: "Colour of Alexa 488" })).toBeNull();
    const swatch = screen.getByRole("button", { name: "Colour of Alexa 488: Green" });
    expect(swatch).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(swatch);
    const palette = screen.getByRole("radiogroup", { name: "Colour of Alexa 488" });
    expect(palette.querySelectorAll("[role='radio']")).toHaveLength(8);
    fireEvent.click(screen.getByRole("radio", { name: "Red" }));
    expect(update).toHaveBeenCalledWith(0, { color: "red" });
    expect(screen.queryByRole("radiogroup", { name: "Colour of Alexa 488" })).toBeNull();
  });
});
