// The names the interface shares with the engine, held to tests/shared_names.json (tests/test_shared_names.py).

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEVICE_WORDS } from "@/lib/recordCompute";
import { DEVICES } from "./client";
import { DENSE_NUCLEI, NO_PRESET, PRESET } from "./presets";

const names = JSON.parse(readFileSync(resolve(__dirname, "../../../tests/shared_names.json"), "utf8")) as Record<string, unknown>;

describe("the names shared with the engine", () => {
  it("are the engine's devices, preset setting, no preset and suggested preset", () => {
    expect([...DEVICES]).toEqual(names.devices);
    expect(Object.keys(DEVICE_WORDS)).toEqual(names.devices);
    expect([PRESET, NO_PRESET, DENSE_NUCLEI]).toEqual([names.preset_setting, names.no_preset, names.dense_nuclei]);
  });
});
