// The interface reads channel names as viability.py does: both take the vocabulary from
// src/fluorostats/dyes.json, and both are held to tests/dyes_cases.json (tests/test_viability.py).

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { defaultChannels } from "@/app/store";
import { dyeColor } from "./dyeColors";
import { namesLiveDead } from "./liveDeadDyes";
import { isPlaceholderChannel } from "./channelName";

interface Cases {
  names: { name: string; color: string | null }[];
  stacks: { names: string[]; live_dead: boolean }[];
  placeholders: { name: string; placeholder: boolean }[];
}
const cases = JSON.parse(readFileSync(resolve(__dirname, "../../../tests/dyes_cases.json"), "utf8")) as Cases;

describe("channel names, as the shared cases read them", () => {
  it("show each channel in its dye's colour", () => {
    expect(cases.names.length).toBeGreaterThan(10);
    for (const c of cases.names) expect([c.name, dyeColor(c.name)]).toEqual([c.name, c.color]);
  });
  it("choose Live/Dead only for a live dye's name and a dead dye's name", () => {
    for (const s of cases.stacks) expect([s.names, namesLiveDead(s.names)]).toEqual([s.names, s.live_dead]);
  });
  it("name a channel by its place when its name only numbers it, by the engine's rule (cycle lib #6)", () => {
    expect(cases.placeholders.length).toBeGreaterThan(10);
    for (const c of cases.placeholders) expect([c.name, isPlaceholderChannel(c.name)]).toEqual([c.name, c.placeholder]);
  });
  it("colour a stack's channels by them, each colour once while one is free", () => {
    expect(defaultChannels(3, ["DAPI", "Calcein AM", "PI"]).map((c) => c.color)).toEqual(["blue", "green", "red"]);
  });
});
