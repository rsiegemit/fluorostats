import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import type { Param } from "@/api/types";
import labelled from "@/test/catalogLabels.json";
import { CHANNELS_READING, SettingsForm } from "./SettingsForm";

const WINDOWS = { name: "auc_windows_um", label: "Depth ranges", help: "", kind: "windows", default: [[0, 100], "full"], advanced: false } as Param;

function Harness({ seen }: { seen: unknown[] }) {
  const [values, setValues] = useState<Record<string, unknown>>({ auc_windows_um: [[0, 100], "full"] });
  return (
    <>
      <SettingsForm
        params={[WINDOWS]}
        values={values}
        onChange={(n, v) => {
          seen.push(v);
          setValues({ ...values, [n]: v });
        }}
      />
      <button type="button" onClick={() => setValues({ auc_windows_um: [[0, 200]] })}>
        reset
      </button>
    </>
  );
}

describe("SettingsForm choices", () => {
  it("puts a setting with a long choice under its label, whole, and keeps it there whichever choice is made", () => {
    const FROM = { name: "condition_from", label: "Condition comes from", help: "", kind: "choice", default: "parent", choices: ["parent", "name"], choice_labels: { parent: "Folder the file is in", name: "Name" }, advanced: false } as unknown as Param;
    const { rerender } = render(<SettingsForm params={[FROM]} values={{ condition_from: "parent" }} onChange={() => {}} />);
    expect(screen.getByLabelText("Condition comes from").closest(".field")).not.toHaveClass("inline");
    // no jump to another layout when a short choice is made
    rerender(<SettingsForm params={[FROM]} values={{ condition_from: "name" }} onChange={() => {}} />);
    expect(screen.getByLabelText("Condition comes from").closest(".field")).not.toHaveClass("inline");
    const AXIS = { name: "axis", label: "Axis", help: "", kind: "choice", default: "z", choices: ["z", "y"], choice_labels: { z: "Depth", y: "Height" }, advanced: false } as unknown as Param;
    rerender(<SettingsForm params={[AXIS]} values={{ axis: "y" }} onChange={() => {}} />);
    expect(screen.getByLabelText("Axis").closest(".field")).toHaveClass("inline");
    // one layout for every menu of a form: a short one goes under its label too when another must (r13 aes N16)
    rerender(<SettingsForm params={[AXIS, FROM]} values={{ axis: "y", condition_from: "name" }} onChange={() => {}} />);
    expect(screen.getByLabelText("Axis").closest(".field")).not.toHaveClass("inline");
  });
});

describe("SettingsForm switch that cannot apply", () => {
  it("is shown off and disabled, with why beside it (r14 walk-3 R14-4)", () => {
    const SWITCH = { name: "shortcuts_2d", label: "Compare 2D shortcuts with 3D", help: "", kind: "boolean", default: false, advanced: false } as Param;
    render(<SettingsForm params={[SWITCH]} values={{ shortcuts_2d: true }} onChange={() => {}} unavailable={{ shortcuts_2d: "Needs z-stacks: every image here is a single plane." }} />);
    const sw = screen.getByRole("switch", { name: "Compare 2D shortcuts with 3D" });
    expect(sw).toBeDisabled();
    expect(sw).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("Needs z-stacks: every image here is a single plane.")).toBeInTheDocument();
  });
});

describe("SettingsForm windows setting", () => {
  it("puts the windows fitted to the stacks back in one click once others are typed, never the catalog's (which may lie past a shallow stack)", () => {
    const seen: unknown[] = [];
    const fitted = { values: { auc_windows_um: [[0, 20], "full"] }, from: "the stacks' depth" };
    const { rerender } = render(<SettingsForm params={[WINDOWS]} values={{ auc_windows_um: [[0, 70], "full"] }} onChange={(_, v) => seen.push(v)} given={fitted} />);
    fireEvent.click(screen.getByRole("button", { name: "Use 0–20, full" }));
    expect(seen).toEqual([[[0, 20], "full"]]);
    rerender(<SettingsForm params={[WINDOWS]} values={{ auc_windows_um: [[0, 20], "full"] }} onChange={() => {}} given={fitted} />);
    expect(screen.queryByRole("button", { name: /^Use / })).toBeNull();
    // nothing fitted: no button offering the catalog's 0–100 on stacks it may not reach
    rerender(<SettingsForm params={[WINDOWS]} values={{ auc_windows_um: [[0, 70], "full"] }} onChange={() => {}} />);
    expect(screen.queryByRole("button", { name: /^Use / })).toBeNull();
  });

  it("shows the windows as text, keeps what is typed and sends the parsed windows", () => {
    const seen: unknown[] = [];
    render(<Harness seen={seen} />);
    const box = screen.getByLabelText("Depth ranges") as HTMLInputElement;
    expect(box.value).toBe("0–100, full");
    fireEvent.change(box, { target: { value: "0-384, " } });
    expect(box.value).toBe("0-384, ");
    expect(seen).toEqual([[[0, 384]]]);
    fireEvent.click(screen.getByText("reset"));
    expect(box.value).toBe("0–200");
  });
});

describe("SettingsForm list of choices", () => {
  const METRICS = { name: "metrics", label: "Measures", help: "", kind: "metrics", default: [], advanced: false } as unknown as Param;
  const columns = ["live_coverage", "dead_coverage", "viability_area", "live_cells", "dead_cells", "snr", "crowding"];
  function Choices({ seen }: { seen: unknown[] }) {
    const [values, setValues] = useState<Record<string, unknown>>({ metrics: ["snr"] });
    const labels = Object.fromEntries(columns.map((c) => [c, c.replace(/_/g, " ")]));
    return (
      <SettingsForm
        params={[METRICS]}
        values={values}
        context={{ table: { columns, numeric: columns, groups: [], columnLabels: labels } }}
        onChange={(n, v) => {
          seen.push(v);
          setValues({ ...values, [n]: v });
        }}
      />
    );
  }
  it("is a row and a switch per choice, with a filter on a long list and the count chosen beside its name", () => {
    const seen: unknown[] = [];
    render(<Choices seen={seen} />);
    const group = screen.getByRole("group", { name: "Measures" });
    expect(group).toHaveTextContent("1 chosen");
    expect(screen.getAllByRole("switch")).toHaveLength(7);
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "live cells" }));
    expect(seen.at(-1)).toEqual(["snr", "live_cells"]);
    expect(group).toHaveTextContent("2 chosen");
    // the filter matches the name, in any case, word by word
    fireEvent.change(screen.getByRole("searchbox", { name: "Filter measures" }), { target: { value: "COVERAGE dead" } });
    expect(screen.getAllByRole("switch").map((el) => el.getAttribute("aria-label"))).toEqual(["dead coverage"]);
    fireEvent.change(screen.getByRole("searchbox", { name: "Filter measures" }), { target: { value: "zzz" } });
    expect(screen.getByText("No measures match “zzz”.")).toBeInTheDocument();
  });
});

describe("SettingsForm reset", () => {
  it("offers Reset to defaults only while a setting differs from its default", () => {
    const onReset = vi.fn();
    const { rerender } = render(<SettingsForm params={[WINDOWS]} values={{ auc_windows_um: [[0, 100], "full"] }} onChange={() => {}} onReset={onReset} />);
    expect(screen.queryByRole("button", { name: "Reset to defaults" })).toBeNull();
    rerender(<SettingsForm params={[WINDOWS]} values={{ auc_windows_um: [[0, 200]] }} onChange={() => {}} onReset={onReset} />);
    fireEvent.click(screen.getByRole("button", { name: "Reset to defaults" }));
    expect(onReset).toHaveBeenCalledOnce();
  });
  it("hides Reset and marks the row when a value only differs because the app filled it in", () => {
    const DYE = { name: "dye", label: "Dye name on figures", help: "", kind: "text", default: null, advanced: false } as unknown as Param;
    const given = { values: { dye: "GFP" }, from: "the stack" };
    const { rerender } = render(<SettingsForm params={[DYE]} values={{ dye: "GFP" }} onChange={() => {}} onReset={() => {}} given={given} />);
    expect(screen.queryByRole("button", { name: "Reset to defaults" })).toBeNull();
    expect(screen.getByText("Set from the stack")).toBeInTheDocument();
    rerender(<SettingsForm params={[DYE]} values={{ dye: "RFP" }} onChange={() => {}} onReset={() => {}} given={given} />);
    expect(screen.getByRole("button", { name: "Reset to defaults" })).toBeInTheDocument();
    expect(screen.queryByText("Set from the stack")).toBeNull();
  });
  it("offers back the windows fitted to the stack, never the catalog's deeper ones it would run past", () => {
    const fitted = [[0, 20], [0, 40], "full"];
    const given = { values: { auc_windows_um: fitted }, from: "the stack" };
    const onChange = vi.fn();
    render(<SettingsForm params={[WINDOWS]} values={{ auc_windows_um: [[0, 10]] }} onChange={onChange} given={given} />);
    fireEvent.click(screen.getByRole("button", { name: "Use 0–20, 0–40, full" }));
    expect(onChange).toHaveBeenCalledWith("auc_windows_um", fitted);
    expect(screen.queryByRole("button", { name: /0–100/ })).toBeNull();
  });
  it("never counts a value filled from the channel or fitted to the stacks as changed, and says where each came from", () => {
    const DYE = { name: "dye", label: "Dye name on figures", help: "", kind: "text", default: null, advanced: true } as unknown as Param;
    const FITTED = { ...WINDOWS, advanced: true };
    const given = { values: { dye: "FITC", auc_windows_um: [[0, 50], "full"] }, from: "Explore", fromEach: { dye: "the channel's name", auc_windows_um: "the stacks' depth" } };
    render(<SettingsForm params={[DYE, FITTED]} values={{ dye: "FITC", auc_windows_um: [[0, 50], "full"] }} onChange={() => {}} onReset={() => {}} given={given} />);
    expect(screen.queryByRole("button", { name: "Reset to defaults" })).toBeNull();
    const more = screen.getByRole("button", { name: /^2 more settings/ });
    expect(more).toHaveTextContent("2 more settings, 1 set from the channel's name, 1 set from the stacks' depth");
    expect(more).not.toHaveTextContent("changed");
    fireEvent.click(more);
    expect(screen.getByText("Set from the channel's name")).toBeInTheDocument();
    expect(screen.getByText("Set from the stacks' depth")).toBeInTheDocument();
  });
});

const WHERE = { name: "where", label: "Only rows where", help: "", kind: "filters", default: [], advanced: false } as unknown as Param;

function FiltersHarness({ seen, values }: { seen: unknown[]; values: Record<string, string[]> }) {
  const [form, setForm] = useState<Record<string, unknown>>({ where: [] });
  return (
    <SettingsForm
      params={[WHERE]}
      values={form}
      context={{ table: { columns: [], numeric: [], groups: [], values } }}
      onChange={(n, v) => {
        seen.push(v);
        setForm({ ...form, [n]: v });
      }}
    />
  );
}

describe("SettingsForm row filters", () => {
  it("adds, changes and removes filters as COLUMN=VALUE", () => {
    const seen: unknown[] = [];
    render(<FiltersHarness seen={seen} values={{ role: ["primary", "aux"], group: ["A", "B"] }} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a filter" }));
    expect(seen.at(-1)).toEqual(["role=primary"]);
    fireEvent.change(screen.getByRole("combobox", { name: "Only rows where: role is" }), { target: { value: "aux" } });
    expect(seen.at(-1)).toEqual(["role=aux"]);
    fireEvent.change(screen.getByRole("combobox", { name: "Only rows where: column" }), { target: { value: "group" } });
    expect(seen.at(-1)).toEqual(["group=A"]);
    fireEvent.click(screen.getByRole("button", { name: "Add another filter" }));
    expect(seen.at(-1)).toEqual(["group=A", "role=primary"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove the filter group is A" }));
    expect(seen.at(-1)).toEqual(["role=primary"]);
  });

  it("says when the table has no text column to filter by", () => {
    render(<FiltersHarness seen={[]} values={{}} />);
    expect(screen.getByText("The table has no text column to filter by.")).toBeInTheDocument();
  });
});

// "Split touching objects": the slider stops at 30 µm, the command takes any distance ≥ 0.
const SPLIT = { name: "split", label: "Split touching objects", help: "", kind: "number", default: 0, min: 0, max: 30, lowest: 0, highest: null, step: 0.5, advanced: false } as unknown as Param;

describe("SettingsForm number limits", () => {
  it("accepts a typed value past the slider's end, down to the command's own limit", () => {
    const seen: unknown[] = [];
    render(<SettingsForm params={[SPLIT]} values={{ split: 0 }} onChange={(_, v) => seen.push(v)} />);
    const box = screen.getByLabelText("Split touching objects value");
    fireEvent.change(box, { target: { value: "45" } });
    fireEvent.blur(box);
    fireEvent.change(box, { target: { value: "-3" } });
    fireEvent.blur(box);
    expect(seen).toEqual([45]);  // -3 clamps to 0, the value already set
  });
});

describe("SettingsForm free-text checks", () => {
  it("says beside a typed tile grid what the command would refuse", () => {
    const grid = { name: "tile_grid", label: "Tiles for coverage uniformity", help: "", kind: "text", default: "5,5", advanced: false } as Param;
    const { rerender } = render(<SettingsForm params={[grid]} values={{ tile_grid: "5,5" }} onChange={() => {}} />);
    expect(screen.queryByText(/whole numbers/)).toBeNull();
    rerender(<SettingsForm params={[grid]} values={{ tile_grid: "five" }} onChange={() => {}} />);
    expect(screen.getByText("Tiles for coverage uniformity: type rows,columns as two whole numbers of 1 or more, e.g. 5,5.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Tiles for coverage uniformity" })).toHaveAttribute("aria-invalid", "true");
  });
});

const CHANNEL = { name: "channel", label: "Channel to measure", help: "", kind: "channel", default: null, advanced: false } as Param;
const TWO_CHANNELS = [
  { index: 0, name: "DAPI", display_min: 0, display_max: 1 },
  { index: 1, name: "GFP", display_min: 0, display_max: 1 },
];

describe("SettingsForm channel setting", () => {
  it("lists every channel of the stack by its name and shows the one chosen", () => {
    render(<SettingsForm params={[CHANNEL]} values={{ channel: 1 }} onChange={() => {}} channels={TWO_CHANNELS} />);
    const box = screen.getByRole("combobox", { name: "Channel to measure" }) as HTMLSelectElement;
    expect([...box.options].map((o) => o.text)).toEqual(["Automatic", "DAPI", "GFP"]);
    expect(box.selectedOptions[0]!.text).toBe("GFP");
  });

  it("shows a chosen channel the listed ones do not hold as itself, never as Automatic", () => {
    const seen: unknown[] = [];
    render(<SettingsForm params={[CHANNEL]} values={{ channel: 1 }} onChange={(_, v) => seen.push(v)} />);
    const box = screen.getByRole("combobox", { name: "Channel to measure" }) as HTMLSelectElement;
    expect(box.selectedOptions[0]!.text).toBe("Channel 2");
    fireEvent.change(box, { target: { value: "0" } });
    expect(seen).toEqual([0]);
  });

  it("keeps a channel chosen by name", () => {
    const seen: unknown[] = [];
    render(<SettingsForm params={[CHANNEL]} values={{ channel: "GFP" }} onChange={(_, v) => seen.push(v)} />);
    const box = screen.getByRole("combobox", { name: "Channel to measure" }) as HTMLSelectElement;
    expect(box.selectedOptions[0]!.text).toBe("GFP");
    fireEvent.change(box, { target: { value: "" } });
    fireEvent.change(box, { target: { value: "GFP" } });
    expect(seen).toEqual([null, "GFP"]);
  });

  it("says the names are being read while they are, never a stand-in Channel 1 (r14 walk-1 N-4)", () => {
    for (const value of [0, null]) {
      const { unmount } = render(<SettingsForm params={[CHANNEL]} values={{ channel: value }} onChange={() => {}} channels={null} />);
      const box = screen.getByRole("combobox", { name: "Channel to measure" }) as HTMLSelectElement;
      expect([...box.options].map((o) => o.text)).toEqual([CHANNELS_READING]);
      expect(box).toBeDisabled();
      unmount();
    }
  });
});

describe("SettingsForm second factor", () => {
  const FACTOR = { name: "factor", label: "Second factor", help: "", kind: "column", default: null, advanced: false } as unknown as Param;
  const GROUP = { name: "group", label: "Groups come from", help: "", kind: "column", default: "group", advanced: false } as unknown as Param;
  const table = { columns: ["group", "day"], numeric: [], groups: ["A", "B"], groupable: ["group", "day"], columnLabels: { group: "Condition" } };
  it("never offers the group column, and says when nothing else is left (r15 Live/Dead R15-2)", () => {
    const { rerender } = render(<SettingsForm params={[GROUP, FACTOR]} values={{ group: "group" }} onChange={() => {}} context={{ table }} />);
    const options = () => Array.from(screen.getByLabelText("Second factor").querySelectorAll("option")).map((o) => o.textContent);
    expect(options()).toEqual(["Not set", "day"]);
    rerender(<SettingsForm params={[GROUP, FACTOR]} values={{ group: "group" }} onChange={() => {}} context={{ table: { ...table, columns: ["group"], groupable: ["group"] } }} />);
    expect(screen.queryByLabelText("Second factor")).toBeNull();
    expect(screen.getByText("Nothing to choose from.")).toBeInTheDocument();
  });
});

describe("SettingsForm dense-nuclei settings", () => {
  // the server's quant3d settings by name (catalogLabels.json pins their labels to `gui.catalog`)
  const byName = new Map(labelled.find((a) => a.id === "quant3d")!.params.map((p) => [p.name, p.label]));
  const label = (name: string): string => byName.get(name)!;
  const LABELS = Object.fromEntries(["split_seeds", "seed_sigma_um", "seed_h", "attenuation_correction", "local_block_um"].map((n) => [n, label(n)])) as Record<"split_seeds" | "seed_sigma_um" | "seed_h" | "attenuation_correction" | "local_block_um", string>;
  // shown unfolded here (advanced: false); the catalog folds them under "More settings"
  const SEEDS = { name: "split_seeds", label: LABELS.split_seeds, help: "", kind: "choice", default: "distance", choices: ["distance", "log", "hmax"], choice_labels: { distance: "Shape", log: "Blobs", hmax: "Bright peaks" }, advanced: false } as unknown as Param;
  const SIGMA = { name: "seed_sigma_um", label: LABELS.seed_sigma_um, help: "", kind: "number", default: 3, min: 0.5, max: 20, step: 0.5, unit: "µm", needs: "split_seeds=log", advanced: false } as unknown as Param;
  const H = { name: "seed_h", label: LABELS.seed_h, help: "", kind: "number", default: 0.1, min: 0.01, max: 0.5, step: 0.01, needs: "split_seeds=hmax", advanced: false } as unknown as Param;
  const DEPTH = { name: "attenuation_correction", label: LABELS.attenuation_correction, help: "", kind: "choice", default: "none", choices: ["none", "max", "first", "mean"], choice_labels: { none: "Off", max: "To the brightest slice", first: "To the first slice", mean: "To the average slice" }, advanced: false } as unknown as Param;
  const BLOCK = { name: "local_block_um", label: LABELS.local_block_um, help: "", kind: "number", default: 0, min: 0, max: 100, lowest: 0, highest: null, step: 1, unit: "µm", advanced: false } as unknown as Param;
  const all = [DEPTH, BLOCK, SEEDS, SIGMA, H];
  const values = { split_seeds: "distance", seed_sigma_um: 3, seed_h: 0.1, attenuation_correction: "none", local_block_um: 0 };

  it("shows each seed's scale only with its seeding, and sends the choice made", () => {
    const seen: unknown[] = [];
    const { rerender } = render(<SettingsForm params={all} values={values} onChange={(_, v) => seen.push(v)} />);
    expect(screen.queryByLabelText(`${LABELS.seed_sigma_um} value`)).toBeNull();
    expect(screen.queryByLabelText(`${LABELS.seed_h} value`)).toBeNull();
    fireEvent.change(screen.getByLabelText(LABELS.split_seeds), { target: { value: "log" } });
    expect(seen).toEqual(["log"]);
    rerender(<SettingsForm params={all} values={{ ...values, split_seeds: "log" }} onChange={() => {}} />);
    expect(screen.getByLabelText(`${LABELS.seed_sigma_um} value`)).toBeInTheDocument();
    expect(screen.queryByLabelText(`${LABELS.seed_h} value`)).toBeNull();
    rerender(<SettingsForm params={all} values={{ ...values, split_seeds: "hmax" }} onChange={() => {}} />);
    expect(screen.getByLabelText(`${LABELS.seed_h} value`)).toBeInTheDocument();
    expect(screen.queryByLabelText(`${LABELS.seed_sigma_um} value`)).toBeNull();
  });

  it("offers the depth correction in words and takes a typed local block in µm", () => {
    const seen: unknown[] = [];
    render(<SettingsForm params={[DEPTH, BLOCK]} values={values} onChange={(n, v) => seen.push([n, v])} />);
    const options = Array.from(screen.getByLabelText(LABELS.attenuation_correction).querySelectorAll("option")).map((o) => o.textContent);
    expect(options).toEqual(["Off", "To the brightest slice", "To the first slice", "To the average slice"]);
    fireEvent.change(screen.getByLabelText(LABELS.attenuation_correction), { target: { value: "max" } });
    const box = screen.getByLabelText(`${LABELS.local_block_um} value`);
    fireEvent.change(box, { target: { value: "15" } });
    fireEvent.blur(box);
    expect(seen).toEqual([["attenuation_correction", "max"], ["local_block_um", 15]]);
  });
});

// r40 L-a: the voxel size limit looked live beside the µm³ one that replaced it
describe("a size limit another replaces", () => {
  const SIZE = { name: "min_size", label: "Ignore specks smaller than", help: "", kind: "integer", default: 64, min: 0, max: 500, unit: "voxels", advanced: false } as unknown as Param;
  const UM3 = { name: "min_size_um3", label: "Ignore specks smaller than (volume)", help: "", kind: "number", default: 0, min: 0, max: 500, unit: "µm³", advanced: false } as unknown as Param;
  it("is shown disabled, saying why, while the µm³ limit is set, and live without it", () => {
    const { rerender } = render(<SettingsForm params={[SIZE, UM3]} values={{ min_size: 64, min_size_um3: 50 }} onChange={() => {}} />);
    // its reason in the track's place, the value box disabled and described by it
    expect(screen.queryByRole("slider", { name: "Ignore specks smaller than" })).toBeNull();
    const box = screen.getByLabelText("Ignore specks smaller than value");
    expect(box).toBeDisabled();
    expect(box).toHaveAccessibleDescription("Not used: the size limit in µm³ replaces it.");
    rerender(<SettingsForm params={[SIZE, UM3]} values={{ min_size: 64, min_size_um3: 0 }} onChange={() => {}} />);
    expect(screen.getByRole("slider", { name: "Ignore specks smaller than" })).toBeEnabled();
    expect(screen.queryByText(/replaces it/)).toBeNull();
  });

  // r40 L1: a value off the track's step (1 on a 0.036 grid) was read out as the step it snapped to, 1.008
  it("reads out the value set, not the step its track snaps to", () => {
    const SCALE = { name: "threshold_scale", label: "Sensitivity", help: "", kind: "number", default: 1, min: 0, max: 3.6, advanced: false } as unknown as Param;
    render(<SettingsForm params={[SCALE]} values={{ threshold_scale: 1 }} onChange={() => {}} />);
    expect(screen.getByRole("slider", { name: "Sensitivity" })).toHaveAttribute("aria-valuetext", "1");
  });
});
