"""Which file names say the file holds no dye, by the package's blank_words.json: the same
answers as the interface's (gui lib/names.ts ``isBlankName``, held to the same names)."""

from __future__ import annotations

from pathlib import Path

import pytest

from fluorostats.blank_names import names_a_blank, names_maybe_blank


@pytest.mark.parametrize(
    "name",
    [
        "blank 2.tif",
        "Glass no fluoro (3).oib",
        "unstained.tif",
        "no_dye.tif",
        "dye-free 1.tif",
        "Gel minus stain 2.tif",
        "空白 1.tif",
        "ohne Farbstoff 1.tif",
        "sans colorant 2.tif",
        "senza colorante 1.tif",
        "sin colorante 3.tif",
        "sem corante 1.tif",
        "no fluo 1.ome.tif",
        "Leerprobe 1.tif",
        "Hintergrund 2.tif",
        "sfondo 1.tif",
        "zonder kleurstof 1.tif",
        "bez barwnika 1.tif",
        "без красителя 1.tif",
    ],
)
def test_a_name_that_says_no_dye_is_a_blank(name):
    assert names_a_blank(name)
    assert names_a_blank(Path("A") / name)  # a path reads as its file name does


@pytest.mark.parametrize(
    "name",
    [
        # a blank word joined to another, a dye's name left out, a negative control's short
        # name: the interface only asks about these, and a run never takes them for a blank
        "Blank-slate gel 3.tif",
        "no-FITC 1.tif",
        "NC_1.tif",
        "blanco 1.tif",
        "blanc 1.tif",
        "fondo 1.tif",
        # names that only contain the letters
        "Gel A 1.tif",
        "PNC 2.tif",
        "uncontrolled 1.tif",
        "Nocodazole 1.tif",
        "Blankenship 1.tif",
        "Semaphorin 1.tif",
        "Sinusoid 2.tif",
        "Control 2.tif",
    ],
)
def test_any_other_name_is_not(name):
    assert not names_a_blank(name)


@pytest.mark.parametrize(
    "name", ["blanco 1.tif", "blanc 1.tif", "fondo 1.tif", "NC_1.tif", "leer 2.tif"]
)
def test_a_name_with_a_word_that_may_say_blank_is_a_maybe(name):
    assert names_maybe_blank(name) and not names_a_blank(name)


@pytest.mark.parametrize(
    "name", ["blank 2.tif", "Gel A 1.tif", "Control 2.tif", "PNC 2.tif", "Leerprobe 1.tif"]
)
def test_any_other_name_is_no_maybe(name):
    assert not names_maybe_blank(name)
