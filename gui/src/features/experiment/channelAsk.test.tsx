import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { ChannelInfo, Param } from "@/api/types";
import { channelAsk } from "./channelAsk";
import { ChannelAskQuestion } from "./ChannelAskQuestion";

const param = (name: string, label: string, def: number | null = null) => ({ name, label, help: "", kind: "channel", default: def }) as unknown as Param;
const LIVE = param("live_channel", "Live channel");
const DEAD = param("dead_channel", "Dead channel");
const SIGNAL = param("channel", "Channel to measure");
const channels = (...names: string[]): ChannelInfo[] => names.map((name, index) => ({ index, name, display_min: 0, display_max: 1 }));

// Regression (r15 ood L22): a channel taken by position was disclosed in banners and Methods but never asked
describe("Run's question when no channel name says which channel to measure", () => {
  it("asks the settings left to Automatic that no name answers, at the channel the run would take by position", () => {
    expect(channelAsk([LIVE, DEAD], {}, channels("GFP", "RFP"))).toEqual({
      settings: [
        { name: "live_channel", label: "Live channel", guess: 0 },
        { name: "dead_channel", label: "Dead channel", guess: 1 },
      ],
      channels: [
        { index: 0, name: "GFP" },
        { index: 1, name: "RFP" },
      ],
    });
    // a name that shows the role answers it; the other is still asked
    expect(channelAsk([LIVE, DEAD], {}, channels("Calcein", "C2"))?.settings.map((s) => s.name)).toEqual(["dead_channel"]);
    expect(channelAsk([SIGNAL], {}, channels("", "", ""))).toEqual({ settings: [{ name: "channel", label: "Channel to measure", guess: 1 }], channels: [{ index: 0, name: "Channel 1" }, { index: 1, name: "Channel 2" }, { index: 2, name: "Channel 3" }] });
    expect(channelAsk([SIGNAL], {}, channels("a", "b", "c", "d", "e"))?.settings[0]!.guess).toBe(0);
  });

  it("asks nothing when a name says, the setting is chosen, it has a default, or the stack has one channel", () => {
    expect(channelAsk([LIVE, DEAD], {}, channels("Calcein AM", "Propidium iodide"))).toBeNull();
    expect(channelAsk([SIGNAL], {}, channels("DAPI", "Alexa Fluor 488"))).toBeNull();
    expect(channelAsk([LIVE, DEAD], { live_channel: 1, dead_channel: 0 }, channels("C1", "C2"))).toBeNull();
    expect(channelAsk([param("channel", "Dye channel", 0)], {}, channels("C1", "C2"))).toBeNull();
    expect(channelAsk([SIGNAL], {}, channels("C1"))).toBeNull();
    expect(channelAsk([SIGNAL], {}, null)).toBeNull();
    expect(channelAsk([param("associate_channel", "Distance to a second channel")], {}, channels("C1", "C2"))).toBeNull();
  });

  // gen-engine M1 / M6: depth and bright regions leave their channel to the names, as the run reads them (dyes.json)
  it("reads the dye channel as the run does: a signal dye's name, the one stain beside nuclear stains, else asks", () => {
    const DYE = param("channel", "Dye channel");
    expect(channelAsk([DYE], {}, channels("DAPI", "FITC-dextran"))).toBeNull();
    expect(channelAsk([DYE], {}, channels("Phalloidin-647", "DAPI"))).toBeNull();
    expect(channelAsk([DYE], {}, channels("Hoechst", "Texas Red dextran"))).toBeNull();
    // by position the run passes over the nuclear stain to the first stain
    expect(channelAsk([DYE], {}, channels("Ch1", "DAPI", "Ch3"))?.settings).toEqual([{ name: "channel", label: "Dye channel", guess: 0 }]);
  });

  // r16 cells C1: Annexin V marks dying cells, so the run never takes it as live; the question never opens on it
  it("opens on no channel where the run's guess is a stain it never takes as live or dead, and waits for a choice", async () => {
    const onAnswer = vi.fn();
    const ask = channelAsk([LIVE, DEAD], {}, channels("Annexin V-FITC", "PI"))!;
    expect(ask.settings).toEqual([{ name: "live_channel", label: "Live channel", guess: null }]);
    render(<ChannelAskQuestion ask={ask} onAnswer={onAnswer} />);
    expect(screen.getByRole("combobox", { name: "Live channel" })).toHaveValue("");
    expect(screen.getByRole("button", { name: "Use this channel" })).toBeDisabled();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Live channel" }), "0");
    await userEvent.click(screen.getByRole("button", { name: "Use this channel" }));
    expect(onAnswer).toHaveBeenCalledWith({ live_channel: 0 });
  });

  it("is answered with a menu of the channels for each setting, at the run's guess", async () => {
    const onAnswer = vi.fn();
    render(<ChannelAskQuestion ask={channelAsk([LIVE, DEAD], {}, channels("GFP", "RFP"))!} onAnswer={onAnswer} />);
    expect(screen.getByText("No channel name (GFP, RFP) shows the live channel and the dead channel, so the run would take them by position, a guess. Which are they?")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Live channel" })).toHaveValue("0");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Live channel" }), "1");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Dead channel" }), "0");
    await userEvent.click(screen.getByRole("button", { name: "Use these channels" }));
    expect(onAnswer).toHaveBeenCalledWith({ live_channel: 1, dead_channel: 0 });
  });
});
