"""Tests for fluorostats.cli_paths: condition labels from paths (the quant commands
using cli_paths end to end are tested in test_cli.py and test_cli_outputs.py)."""

import warnings
from pathlib import Path

import click
import pytest

from fluorostats import cli_conditions
from fluorostats.cli_paths import (
    other_files,
    PICTURE,
    find_files,
    find_inputs,
    find_samples,
    leave_out,
    note_blank_names,
    preview_of,
    raw_stacks,
)
from fluorostats.cli_conditions import get_condition, name_conditions, pooled_folders
from fluorostats.io import IMAGE_SUFFIXES
from fluorostats.notes import DataNote


def test_get_condition_grandparent(tmp_path):
    """grandparent mode returns parent.parent.name."""
    p = tmp_path / "GrandCond" / "subfolder" / "img.tif"
    p.parent.mkdir(parents=True)
    p.touch()
    assert get_condition(p, "grandparent") == "GrandCond"


def test_get_condition_filename(tmp_path):
    """filename mode returns file stem."""
    p = tmp_path / "somegroup" / "replicate01.tif"
    p.parent.mkdir()
    p.touch()
    assert get_condition(p, "filename") == "replicate01"


@pytest.mark.parametrize("name", ["Ctrl_1.ome.tif", "Ctrl_1.ome.tiff", "Ctrl_1.OME.TIF"])
def test_get_condition_filename_drops_the_whole_ome_suffix(tmp_path, name):
    # Regression (C4): Path.stem strips only ".tif", so the label was "Ctrl_1.ome".
    assert get_condition(tmp_path / name, "filename") == "Ctrl_1"


def test_find_files_skips_the_planes_of_an_oif_companion_folder(tmp_path):
    # Regression (F8): the per-plane TIFFs in "<name>.oif.files" were measured as
    # samples of their own (a spurious condition "Z-03.oif.files" with 18 replicates).
    (tmp_path / "Z-03.oif").write_bytes(b"")
    planes = tmp_path / "Z-03.oif.files"
    planes.mkdir()
    for i in range(3):
        (planes / f"s_C001Z00{i}.tif").write_bytes(b"")
    orphan = tmp_path / "other.oif.files"  # no other.oif beside it: its files stay
    orphan.mkdir()
    (orphan / "a.tif").write_bytes(b"")
    found = find_files(tmp_path, {".oif", ".tif"})
    assert found == [tmp_path / "Z-03.oif", orphan / "a.tif"]


def test_find_inputs_leaves_out_previews_beside_raw_stacks_and_earlier_outputs(tmp_path):
    # Regression (M4): a PNG render beside its .oib was measured as a sample of its own,
    # and an earlier run's overlays inside the input folder were read as images.
    mixed, pngs, old = tmp_path / "A", tmp_path / "B", tmp_path / "A" / "results"
    for d in (mixed, pngs, old / "overlays"):
        d.mkdir(parents=True)
    for f in (mixed / "s1.oib", mixed / "s1.png", mixed / "s1 render.JPG", pngs / "p.png"):
        f.write_bytes(b"x")
    (old / "run_config.json").write_text("{}")
    (old / "overlays" / "s1_overlay.png").write_bytes(b"x")
    found, left_out = find_inputs(tmp_path, {".oib", ".png", ".jpg"})
    assert found == [mixed / "s1.oib", pngs / "p.png"]  # a folder of images only keeps them
    assert left_out == [
        old / "overlays" / "s1_overlay.png",
        mixed / "s1 render.JPG",
        mixed / "s1.png",
    ]
    # the input folder itself may be a run folder: only folders below it are earlier outputs
    (pngs / "run_config.json").write_text("{}")
    assert find_inputs(pngs, {".png"}) == ([pngs / "p.png"], [])
    assert find_inputs(tmp_path, {".oib"}) == ([mixed / "s1.oib"], [])


def test_an_image_is_left_out_as_a_preview_only_when_named_after_a_stack_beside_it(tmp_path):
    # Regression (r14 walk-4 G1): every PNG in a folder holding any volume-format file was
    # left out as a copy of a stack, even beside an empty or an unrelated file.
    empty, other, named = tmp_path / "A", tmp_path / "B", tmp_path / "C"
    for d in (empty, other, named):
        d.mkdir()
    pngs = [empty / f"x{i}.png" for i in range(3)]
    for f in pngs:
        f.write_bytes(b"x")
    (empty / "empty.tif").write_bytes(b"")  # no stack: nothing to be a preview of
    # the PNGs are measured; the empty file is left out, with nothing to read (r14 corr H-B)
    assert find_inputs(empty, {".tif", ".png"}) == (pngs, [empty / "empty.tif"])
    # samples saved in mixed formats (r14 walk-5 N1): numbered alike, none named after another
    for f in ("day 3 1.tif", "day 3 2.png", "y0.png", "stack.tif", "s3.jpg", "s4.bmp"):
        (other / f).write_bytes(b"x")
    assert find_inputs(other, {".tif", ".png", ".jpg", ".bmp"})[1] == []
    # a render named with the stack's first words, told apart by more than a number
    for f in ("Gel A raw format.oib", "Gel A z-stack merge.png", "Gel A raw format MIP.jpg"):
        (named / f).write_bytes(b"x")
    (named / "Gel B.png").write_bytes(b"x")
    stacks = raw_stacks(named)
    assert stacks == [named / "Gel A raw format.oib"]
    assert preview_of(named / "Gel A z-stack merge.png", stacks) == stacks[0]
    assert preview_of(named / "Gel A raw format MIP.jpg", stacks) == stacks[0]
    assert preview_of(named / "Gel B.png", stacks) is None  # one word in common
    assert preview_of(named / "Gel A raw format.oib", stacks) is None  # not a picture
    assert preview_of(named / "_.png", [tmp_path / "_.tif"]) is None  # no words to match
    assert preview_of(named / "Gel A.png", stacks) is None  # its name begins the stack's
    assert find_inputs(named, {".oib", ".png", ".jpg"})[0] == [
        named / "Gel A raw format.oib",
        named / "Gel B.png",
    ]


def _touch(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.touch()
    return path


def test_files_named_by_leave_out_are_not_samples_and_are_named(tmp_path, capsys):
    files = [_touch(tmp_path / "A" / n) for n in ("blank.tif", "s1.tif")]
    files += [_touch(tmp_path / "B" / "s1.tif"), _touch(tmp_path / "B" / "no fluo.tif")]
    named = [tmp_path / "B" / "no fluo.tif", tmp_path / "A" / ".." / "A" / "blank.tif"]
    samples, left = leave_out(files, tmp_path, named)
    assert left == [tmp_path / "A" / "blank.tif", tmp_path / "B" / "no fluo.tif"]
    assert samples == [tmp_path / "A" / "s1.tif", tmp_path / "B" / "s1.tif"]
    out = capsys.readouterr().out
    assert "Left out 2 files (--leave-out)" in out and "  A/blank.tif" in out


def test_files_named_like_blanks_stay_samples_unless_named(tmp_path):
    # never guessed from a name: a "Control" condition of "Control 1", "Control 2" is samples
    files = [_touch(tmp_path / "Control" / f"Control {i}.tif") for i in (1, 2)]
    files += [_touch(tmp_path / "A" / "blank.tif")]
    assert leave_out(files, tmp_path, []) == (files, [])


def test_a_sample_named_like_a_blank_is_measured_and_a_note_says_so(tmp_path):
    files = [_touch(tmp_path / "A" / n) for n in ("s1.tif", "blank 2.tif")]
    with pytest.warns(DataNote, match="A/blank 2.tif: its name says it holds no dye") as said:
        assert leave_out(files, tmp_path, []) == (files, [])
        note_blank_names(files)
    assert [w.message.code for w in said] == ["blank_named"]  # type: ignore[attr-defined]
    with warnings.catch_warnings():  # a blank named with --leave-out is no sample to say it of
        warnings.simplefilter("error")
        samples, left = leave_out(files, tmp_path, files[1:])
        assert (samples, left) == (files[:1], files[1:])
        note_blank_names(samples)


def test_a_sample_with_a_word_that_may_say_blank_is_measured_and_a_note_says_so(tmp_path):
    # Regression (r19 newlab NL3): "blanco" was measured unsaid; the interface asks about it
    files = [_touch(tmp_path / "A" / n) for n in ("s1.tif", "blanco 2.tif")]
    with pytest.warns(
        DataNote, match="A/blanco 2.tif: its name has a word that may say it holds no dye"
    ) as said:
        note_blank_names(files)
    assert [w.message.code for w in said] == ["blank_maybe"]  # type: ignore[attr-defined]


def test_leave_out_refuses_a_file_that_is_not_an_input(tmp_path):
    files = [_touch(tmp_path / "in" / "A" / "s1.tif")]
    stray = _touch(tmp_path / "elsewhere" / "blank.tif")
    with pytest.raises(click.UsageError, match="is not one of the files found in"):
        leave_out(files, tmp_path / "in", [stray])


def test_a_picture_named_after_a_raw_file_that_cannot_be_opened_is_measured(tmp_path, capsys):
    # Regression (r15 quant walk G-new-1): a PNG named after an OIF copied without its
    # data folder was dropped as its preview, so that sample was lost.
    for f in ("lumen.oif", "lumen.png", "flow.oib", "flow.png", "gone.oif", "gone MIP.png"):
        (tmp_path / f).write_bytes(b"x")
    (tmp_path / "deep.oif").write_bytes(b"x")
    (tmp_path / "deep.oif.files").mkdir()  # an OIF with its data folder opens
    assert raw_stacks(tmp_path) == [tmp_path / "deep.oif", tmp_path / "flow.oib"]
    found, left_out = find_inputs(tmp_path, IMAGE_SUFFIXES)
    assert left_out == [tmp_path / "flow.png"]  # still the preview of the readable stack
    assert {tmp_path / "lumen.png", tmp_path / "gone MIP.png"} <= set(found)
    samples, _, auto = find_samples(tmp_path, volumes=False)
    assert tmp_path / "lumen.png" in samples and tmp_path / "lumen.oif" in samples
    assert [a["file"] for a in auto] == [str((tmp_path / "flow.png").resolve())]
    out = capsys.readouterr().out
    assert "Measured 2 picture(s) named after a raw file beside them that cannot be read" in out
    assert "lumen.png (lumen.oif)" in out and "gone MIP.png (gone.oif)" in out


def test_a_picture_saying_more_before_the_stacks_words_is_another_sample(tmp_path, capsys):
    # Regression (r29 real-data R2, r15 G-new-1): "Cells in channel no flow monolayer.png" was the
    # preview of "Cells in channel flow.oib", a different sample, and was lost from the run.
    for f in (
        "Cells in channel flow.oib",
        "Cells in channel flow.png",
        "Cells in channel no flow monolayer.oif",  # its data folder is missing: cannot open
        "Cells in channel no flow monolayer.png",
    ):
        (tmp_path / f).write_bytes(b"x")
    stacks = raw_stacks(tmp_path)
    assert stacks == [tmp_path / "Cells in channel flow.oib"]
    other = tmp_path / "Cells in channel no flow monolayer.png"
    assert preview_of(other, stacks) is None  # "no" comes before the words the stack ends in
    assert preview_of(tmp_path / "Cells in channel flow.png", stacks) == stacks[0]
    samples, _, auto = find_samples(tmp_path, volumes=False)
    assert other in samples
    assert [a["file"] for a in auto] == [str((tmp_path / "Cells in channel flow.png").resolve())]
    assert "Cells in channel no flow monolayer.png (Cells in channel no flow monolayer.oif)" in (
        capsys.readouterr().out
    )
    # with no raw file of its own beside it, it is still measured: it is not named after the stack
    (tmp_path / "Cells in channel no flow monolayer.oif").unlink()
    assert other in find_inputs(tmp_path, IMAGE_SUFFIXES)[0]


def test_pictures_told_apart_by_a_replicate_letter_are_samples(tmp_path):
    # Regression (r15 walk N12): "gel a.png" and "gel b.png" beside "gel c.tif" were left
    # out as its previews, leaving one sample per condition.
    for f in ("Ctrl gel a.png", "Ctrl gel b.png", "Ctrl gel c.tif", "Ctrl gel c MIP.png"):
        (tmp_path / f).write_bytes(b"x")
    for f in ("s ii.png", "s iv.tif", "x B2.png", "x A1.tif"):
        (tmp_path / f).write_bytes(b"x")
    found, left_out = find_inputs(tmp_path, IMAGE_SUFFIXES)
    assert left_out == [tmp_path / "Ctrl gel c MIP.png"]
    assert len(found) == 7


def test_a_volume_run_records_a_stack_preview_it_left_out(tmp_path, capsys):
    # Regression (r15 paper G8): a 3D run left a stack's preview PNG out with no record
    # line, unlike a 2D run's PREVIEW reason.
    # and a picture saved again under its name in another format (r15 walk N1 (copies))
    for f in ("A/stack 1.tif", "A/stack 1.png", "A/other.png", "A/other.jpg"):
        _touch(tmp_path / f).write_bytes(b"x")
    samples, _, auto = find_samples(tmp_path, volumes=True)
    assert samples == [tmp_path / "A" / "stack 1.tif"]
    at = str((tmp_path / "A").resolve())
    assert auto == [
        {"file": f"{at}/other.jpg", "why": "copy", "kept": f"{at}/other.png"},
        {"file": f"{at}/stack 1.png", "why": "preview"},
        {"file": f"{at}/other.png", "why": "picture"},  # the copy kept: a picture, no z-stack
    ]
    assert "A/stack 1.png" in capsys.readouterr().out


def test_a_3d_folder_run_records_the_loose_pictures_it_cannot_measure(tmp_path, capsys):
    """r15 hardcoded G8: a picture that is no stack's preview is said and recorded, never
    dropped in silence; a preview stays its stack's."""
    a = tmp_path / "A"
    a.mkdir()
    for f in (a / "s1.oib", a / "s1.png", a / "unrelated.png", tmp_path / "loose.jpg"):
        f.write_bytes(b"x")
    found, _, auto = find_samples(tmp_path, volumes=True, label_mode="none")
    assert found == [a / "s1.oib"]
    loose = sorted(str(f.resolve()) for f in (a / "unrelated.png", tmp_path / "loose.jpg"))
    # the loose pictures as pictures; the preview as its stack's (r15 paper G8)
    assert sorted(e["file"] for e in auto if e["why"] == PICTURE) == loose
    assert [e["file"] for e in auto if e["why"] != PICTURE] == [str((a / "s1.png").resolve())]
    said = capsys.readouterr().out
    assert "Left out 2 picture(s), single planes, not z-stacks" in said
    assert "A/unrelated.png" in said
    # recorded alike when nothing is said on the console
    assert find_samples(tmp_path, volumes=True, echo=False, label_mode="none")[2] == auto
    assert capsys.readouterr().out == ""
    # a 2D run measures pictures: none is left out as one
    as_2d = find_samples(tmp_path, volumes=False, echo=False, label_mode="none")[2]
    assert PICTURE not in {e["why"] for e in as_2d}


def test_a_folder_run_says_which_files_it_passes_over(tmp_path, capsys):
    """r15 walk N2: a sample sheet or notes beside the stacks are named on the console, never
    passed over in silence; hidden files, a folder volume's or OIF's own files and an earlier
    run's outputs are no such file."""
    a = tmp_path / "A"
    (a / "s1.oif.files").mkdir(parents=True)
    (tmp_path / "old").mkdir()
    for f in (a / "s1.oif", a / "s1.oif.files" / "s1.pty", a / "samples.csv", a / ".DS_Store"):
        f.write_bytes(b"x")
    for i in range(6):
        (tmp_path / f"note{i}.txt").write_text("x")
    (tmp_path / "old" / "run_config.json").write_text("{}")
    (tmp_path / "old" / "per_file.csv").write_text("x")
    others = other_files(tmp_path)
    assert others == [a / "samples.csv", *(tmp_path / f"note{i}.txt" for i in range(6))]
    find_samples(tmp_path, volumes=True, label_mode="none")
    said = capsys.readouterr().out
    assert "Not measured: 7 file(s) that are no image or stack: A/samples.csv, note0.txt" in said
    assert "note3.txt and 2 more" in said


def _plane_folder(folder, stacks=("s1", "s2")):
    for s in stacks:
        for z in range(3):
            _touch(folder / f"{s}_z{z:02d}.tif")
    return folder


def test_a_folder_of_several_stacks_planes_is_its_own_condition(tmp_path):
    # Regression (r19 synthetic N6): Ctrl/ and Drug/ of plane files both read as the dataset folder
    ctrl, drug = (_plane_folder(tmp_path / "ds" / c) for c in ("Ctrl", "Drug"))
    assert [get_condition(f, "parent") for f in (ctrl, drug)] == ["Ctrl", "Drug"]
    assert get_condition(ctrl, "grandparent") == "ds"
    # a folder of one stack is the stack: its parent is the condition, as before
    one = _plane_folder(tmp_path / "ds" / "Ctrl2" / "stack", ("s1",))
    assert get_condition(one, "parent") == "Ctrl2"
    other = _plane_folder(tmp_path / "ds2" / "Ctrl")
    assert pooled_folders([ctrl, other]) == {"Ctrl": {ctrl, other}}


def test_days_pooled_by_a_file_name_condition_are_said():
    """ "20240105_Ctrl_1".."_3" and "20240112_Ctrl_1": the date is no part of the condition
    (`say_pooled_dates`, the file-name counterpart of `say_pooled_conditions`)."""
    from pathlib import Path

    from fluorostats import notes

    names = [f"20240105_{c}_{i}.tif" for c in ("Ctrl", "Drug") for i in (1, 2, 3)]
    files = [Path("in") / n for n in [*names, "20240112_Ctrl_1.tif"]]
    of = name_conditions(files)
    assert of[cli_conditions._at(files[-1])] == "Ctrl"
    with pytest.warns(notes.DataNote, match=r"'Ctrl' pools .* \(20240105, 20240112\)") as rec:
        cli_conditions.say_pooled_dates(files, of)
    assert [m.message.code for m in rec] == ["conditions_pooled"]
    one_day = files[:-1]
    with warnings.catch_warnings():
        warnings.simplefilter("error", notes.DataNote)
        cli_conditions.say_pooled_dates(one_day, name_conditions(one_day))


def test_folders_of_batches_with_one_stack_of_each_name_read_by_name_across_them():
    # Regression (r33 real-data N3): "Plate A" and "Plate B" each hold one 4h and one 72 h stack
    files = [Path(f"/d/{p}/{n}.tif") for p in ("Plate A", "Plate B") for n in ("4h_1", "72 h (1)")]
    groups = name_conditions(files)
    assert sorted(set(groups.values())) == ["4h", "72 h"]
    assert sum(g == "4h" for g in groups.values()) == 2
    # a folder that does not name a batch keeps the rule of two stacks of a name in it
    kept = name_conditions(
        [Path(f"/d/{p}/{n}.tif") for p in ("Ctrl", "Drug") for n in ("4h_1", "72 h (1)")]
    )
    assert sorted(set(kept.values())) == ["4h_1", "72 h (1)"]
