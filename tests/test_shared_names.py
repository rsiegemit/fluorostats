"""The names the engine and the interface both use (tests/shared_names.json, read by
gui/src/api/sharedNames.test.ts too), and the preset menu's rule (tests/preset_values_cases.json,
read by gui/src/components/PresetPicker.test.tsx too)."""

import json
from pathlib import Path

from fluorostats import backend, presets
from fluorostats.cli import cli
from fluorostats.gui import catalog

HERE = Path(__file__).parent
NAMES = json.loads((HERE / "shared_names.json").read_text("utf-8"))


def test_the_engine_uses_the_shared_names():
    assert list(backend.DEVICES) == NAMES["devices"]
    assert presets.SETTING == NAMES["preset_setting"]
    assert presets.NO_PRESET == NAMES["no_preset"]
    assert presets.DENSE_NUCLEI == NAMES["dense_nuclei"] and presets.DENSE_NUCLEI in presets.PRESETS
    # the option and the catalog's setting go by that name
    for command in ("quant3d", "quant2d"):
        assert presets.SETTING in [p.name for p in cli.commands[command].params]
    assert presets.SETTING in catalog.QUANT_TEXT


def test_chosen_values_reads_the_shared_cases():
    shared = json.loads((HERE / "preset_values_cases.json").read_text("utf-8"))
    assert (shared["setting"], shared["none"]) == (presets.SETTING, presets.NO_PRESET)
    for case in shared["cases"]:
        got = presets.chosen_values(
            case["values"], case["to"], shared["presets"], shared["defaults"]
        )
        assert (case, got) == (case, case["expect"])
