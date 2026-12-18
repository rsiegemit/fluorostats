"""Where the CLI's inputs come from and where its outputs go.

Input discovery (the files and folder volumes under ``--input``; each one's condition
label is `cli_conditions`') and output-folder hygiene (refusing an output inside the input,
mirroring overlay paths, claiming the output folder and removing an earlier run's
outputs before a rerun).
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from pathlib import Path

import click

from . import blank_names, cli_conditions, ground_truth, notes, plane_sequence, report
from .io import (
    DIRECTORY_FORMATS,
    IMAGE_ONLY_SUFFIXES,
    IMAGE_SUFFIXES,
    VOLUME_SUFFIXES,
    DirectoryFormat,
)


# Formats whose file keeps its planes in a companion folder "<file>.files" beside it
# (Olympus OIF): that folder's files belong to the file, they are not inputs.
_COMPANION_FOLDER_OWNERS = (".oif",)


def is_companion_folder(d: Path) -> bool:
    """``d`` is "<file>.files" and <file>, one of :data:`_COMPANION_FOLDER_OWNERS`, is beside it."""
    if not d.name.lower().endswith(".files"):
        return False
    owner = d.with_name(d.name[: -len(".files")])
    return owner.suffix.lower() in _COMPANION_FOLDER_OWNERS and owner.is_file()


def leave_out(
    files: list[Path], root: Path, named: Iterable[Path]
) -> tuple[list[Path], list[Path]]:
    """``files`` as ``(samples, left_out)``, each in input order: the files ``named``
    (``--leave-out``, e.g. blanks: no-dye controls) are not samples, and are named on the
    console. A named file that is not one of ``files`` is a usage error, so a misspelt
    name is never measured as a sample."""
    wanted = {Path(p).resolve() for p in named}
    left = [f for f in files if f.resolve() in wanted]
    missing = sorted(wanted - {f.resolve() for f in left})
    if missing:
        raise click.UsageError(f"--leave-out {missing[0]} is not one of the files found in {root}")
    if left:
        s = "" if len(left) == 1 else "s"
        click.echo(f"Left out {len(left)} file{s} (--leave-out), not measured as samples:")
        for f in left:
            click.echo(f"  {f.relative_to(root).as_posix()}")
    return [f for f in files if f not in left], left


def note_blank_names(measured: Iterable[Path]) -> None:
    """A sample whose name says it holds no dye (`blank_names`), or has a word that may, is
    measured all the same, and said so in a note, once for each file. ``measured`` are the files the run measures
    (`leave_out`'s samples, less those ``--conditions`` does not name): a file it leaves out
    is no sample to say it of."""
    for f in dict.fromkeys(Path(f) for f in measured if blank_names.names_a_blank(f)):
        with notes.about(f):
            notes.note(
                "its name says it holds no dye (a blank), and it is measured as a sample: "
                "--leave-out leaves it out.",
                "blank_named",
            )
    for f in dict.fromkeys(Path(f) for f in measured if blank_names.names_maybe_blank(f)):
        with notes.about(f):
            notes.note(
                "its name has a word that may say it holds no dye (a blank), and it is measured "
                "as a sample: --leave-out leaves it out.",
                "blank_maybe",
            )


# Why `find_samples` left a file out by itself (`left_out_auto` in run_config.json, each
# with the file and, for a copy, the file measured in its place); PICTURE: a single
# picture (PNG, JPEG, BMP) under a z-stack run, which cannot measure it.
EMPTY, COPY, PREVIEW, EARLIER_OUTPUT = "empty", "copy", "preview", "earlier_output"
PICTURE = "picture"


def _say_left_out(
    root: Path, empty: list[Path], derived: list[Path], copies: dict, pictures: list[Path]
) -> None:
    """Name on the console the files `find_samples` left out by itself, and the files
    under ``root`` that are no image or stack."""

    def names(paths) -> str:
        return ", ".join(f.relative_to(root).as_posix() for f in paths)

    if empty:
        click.echo(
            f"Left out {len(empty)} empty file(s) (0 bytes), with nothing to read: {names(empty)}"
        )
    if derived:
        click.echo(
            f"Left out {len(derived)} image(s) derived from raw data (previews beside a raw "
            f"stack, or an earlier run's outputs): {names(derived)}"
        )
    if copies:
        pairs = ", ".join(
            f"{f.relative_to(root).as_posix()} ({kept.name} measured)" for f, kept in copies.items()
        )
        click.echo(
            f"Left out {len(copies)} picture(s) saved again under the same name in another "
            f"format, so each is measured once, from its lossless file: {pairs}"
        )
    # a z-stack run's pictures that are no stack's preview: said and recorded, never dropped
    if pictures:
        click.echo(
            f"Left out {len(pictures)} picture(s), single planes, not z-stacks: {names(pictures)}"
        )
    apple = [f for f in sorted(root.rglob("*")) if f.is_file() and is_apple_metadata(f, root)]
    if apple:
        click.echo(
            f"Left out {len(apple)} macOS metadata file(s) (._ copies and the __MACOSX folder "
            f"of a zip), which are no images: {names(apple[:_OTHERS_SHOWN])}"
            + (f" and {len(apple) - _OTHERS_SHOWN} more" if len(apple) > _OTHERS_SHOWN else "")
        )
    others = other_files(root)
    if others:
        more = f" and {len(others) - _OTHERS_SHOWN} more" if len(others) > _OTHERS_SHOWN else ""
        click.echo(
            f"Not measured: {len(others)} file(s) that are no image or stack: "
            f"{names(others[:_OTHERS_SHOWN])}{more}"
        )


def find_samples(
    root: Path, volumes: bool, echo: bool = True, label_mode: str = "beside"
) -> tuple[list[Path], list[Path], list[dict[str, str]]]:
    """``(samples, label images left out, left out by itself)``: the files a quant
    command measures under ``root`` (`find_inputs`: volumes, folder volumes included, or
    2D images; never an empty file, a preview or an earlier output), less the label
    images or masks ``label_mode`` leaves out (`ground_truth.split_labels`: by default
    those with the image they label beside them). The third item records each file it
    left out by itself, ``{"file", "why"}`` (`EMPTY`, `COPY` with ``"kept"``, `PREVIEW`,
    `EARLIER_OUTPUT` or, for volumes, `PICTURE`), for the run's record. With ``echo`` it names on the console
    the files it left out, and the files named like label images that it measures."""
    found, derived = (
        find_inputs(root, VOLUME_SUFFIXES, DIRECTORY_FORMATS)
        if volumes
        else find_inputs(root, IMAGE_SUFFIXES)
    )
    empty = [f for f in derived if is_empty(f)]
    derived = [f for f in derived if f not in empty]
    # a z-stack run's pictures: each a sample of no z-stack (said below), else a stack's
    # preview or a picture's copy, said and recorded all the same
    pictures: list[Path] = []
    if volumes:
        pictures, dropped = find_inputs(root, IMAGE_ONLY_SUFFIXES)
        derived += [f for f in dropped if not is_empty(f)]
    # a picture beside a raw stack is its preview (said above); elsewhere, a lossier copy
    copies = {
        f: kept
        for f, kept in same_picture(found + derived + pictures).items()
        if f in derived and preview_of(f, raw_stacks(f.parent)) is None
    }
    derived = [f for f in derived if f not in copies]
    found, labels = ground_truth.split_labels(found, label_mode)
    if echo:
        _say_left_out(root, empty, derived, copies, pictures)
        _say_labels(root, found, labels, label_mode)
        _say_unopened(root, found)
    auto = [{"file": str(f.resolve()), "why": EMPTY} for f in empty]
    auto += [
        {"file": str(f.resolve()), "why": COPY, "kept": str(kept.resolve())}
        for f, kept in copies.items()
    ]
    auto += [
        {"file": str(f.resolve()), "why": PREVIEW if _is_preview(f) else EARLIER_OUTPUT}
        for f in derived
    ]
    auto += [{"file": str(f.resolve()), "why": PICTURE} for f in pictures]
    return found, labels, auto


def nothing_found(root: Path, volumes: bool, auto: list[dict[str, str]]) -> click.UsageError:
    """The usage error of a quant run with nothing to measure under ``root``: the formats
    its command reads, where to put the files, and what to do with the files it left out
    by itself (``auto``, `find_samples`): pictures need the 2D command, empty files an export."""
    noun, suffixes = ("volume", VOLUME_SUFFIXES) if volumes else ("image", IMAGE_SUFFIXES)
    why = {a["why"] for a in auto}
    text = (
        f"No {noun} files found in {root}: quant{3 if volumes else 2}d reads "
        f"{', '.join(sorted(suffixes))}. Put the files in the folder (one subfolder for each "
        "condition), or give --input the folder that holds them."
    )
    others = other_files(root)
    if others:  # what the folder does hold, so "nothing to measure" has its reason
        s = "" if len(others) == 1 else "s"
        text += (
            f" It holds {len(others)} file{s} that {'is' if len(others) == 1 else 'are'} no "
            f"image or stack: {', '.join(f.relative_to(root).as_posix() for f in others[:_OTHERS_SHOWN])}."
        )
    if PICTURE in why:
        text += " Its pictures are single planes, not z-stacks: measure them with quant2d."
    if EMPTY in why:
        text += " Its empty files (0 bytes) have nothing to read: export them again."
    return click.UsageError(text)


def refuse_planes(found: list[Path], root: Path) -> None:
    """A usage error when ``found`` holds the plane files of a stack saved plane by plane
    (`plane_sequence.planes_among`): each would be measured as a sample of its own."""
    stacks = plane_sequence.planes_among(found)
    if stacks:
        said = "; ".join(
            f"{len(fs)} files like {fs[0].relative_to(root).as_posix()}" for fs in stacks.values()
        )
        raise click.UsageError(
            "These look like z-stacks saved plane by plane (their names number the z "
            f"planes), not separate samples: {said}. Put each stack's planes in a folder of "
            "their own: the 3D analyses read such a folder as one stack."
        )


def refuse_channel_files(files: list[Path], root: Path) -> None:
    """A usage error when ``files`` holds fields saved one file per channel
    (`plane_sequence.channel_files`): measured as they are, each channel is a replicate of
    the others, and a nuclear stain pools with the signal."""
    fields = plane_sequence.channel_files(files)
    if fields:
        first = next(iter(fields.values()))
        e_g = " and ".join(f.relative_to(root).as_posix() for f in first)
        raise click.UsageError(
            f"These look like one file per channel, not separate samples: {len(fields)} fields "
            f"saved as {len(first)} files each (like {e_g}). Measured as they are, each "
            "channel counts as a replicate of the others. Leave out the files of the channels "
            "not to measure (--leave-out), name the files to measure with --conditions, or "
            "export each field as one file holding its channels."
        )


# The most of the other files in a folder run (`other_files`) the console names; more are counted.
_OTHERS_SHOWN = 5


def other_files(root: Path) -> list[Path]:
    """The files under ``root`` no analysis reads (a sample sheet, notes, a CSV), so a
    folder run says it passed them over: never a hidden file, nor one inside a folder
    volume, an OIF's companion folder or an earlier run's output folder."""
    entries = sorted(root.rglob("*"))
    skipped = [
        d
        for d in entries
        if d.is_dir()
        and (
            is_companion_folder(d)
            or (d / report.RUN_RECORD).is_file()
            or any(f.probe(d) for f in DIRECTORY_FORMATS)
        )
    ]
    return [
        f
        for f in entries
        if f.is_file()
        and f.suffix.lower() not in IMAGE_SUFFIXES | VOLUME_SUFFIXES
        and not any(part.startswith(".") for part in f.relative_to(root).parts)
        and not is_apple_metadata(f, root)  # said on its own (`_say_left_out`)
        and not any(f.is_relative_to(d) for d in skipped)
    ]


def is_empty(f: Path) -> bool:
    """Whether ``f`` is a file of 0 bytes: nothing to read, whatever its format (a
    folder volume is not a file)."""
    return f.is_file() and f.stat().st_size == 0


def _is_preview(f: Path) -> bool:
    """Whether a file `find_inputs` left out as derived is a preview of a raw stack beside
    it (`preview_of`), else it is in an earlier run's output folder."""
    return preview_of(f, raw_stacks(f.parent)) is not None


def _say_unopened(root: Path, samples: list[Path]) -> None:
    """Name the pictures among ``samples`` measured although named after a raw file
    beside them, because that file cannot be opened (`_unopened_namesakes`)."""
    pairs = [(f, shut[0]) for f in samples if (shut := _unopened_namesakes(f))]
    if pairs:
        said = ", ".join(f"{f.relative_to(root).as_posix()} ({raw.name})" for f, raw in pairs)
        click.echo(
            f"Measured {len(pairs)} picture(s) named after a raw file beside them that "
            f"cannot be read, so each picture is measured in its place: {said}"
        )


def _say_labels(root: Path, samples: list[Path], labels: list[Path], mode: str) -> None:
    """Name the label images ``labels`` left out, and the ``samples`` measured although
    their names say label image or mask (`ground_truth.named_as_labels`)."""

    def names(files: list[Path]) -> str:
        return ", ".join(f.relative_to(root).as_posix() for f in files)

    if labels:
        why = "each beside the image it labels" if mode == "beside" else "--label-images all"
        click.echo(
            f"Left out {len(labels)} label image(s) or mask(s) ({why}), ground truth to score "
            f"a segmentation against, not samples: {names(labels)}. "
            "--label-images none measures them."
        )
    named = [f for f in samples if ground_truth.named_as_labels(f)]
    if named:
        why = "--label-images none" if mode == "none" else "no image they label is beside them"
        click.echo(
            f"Measured {len(named)} file(s) named like a label image or mask as samples "
            f"({why}): {names(named)}"
            + (". --label-images all leaves them out." if mode != "all" else "")
        )


def is_apple_metadata(f: Path, root: Path) -> bool:
    """Whether ``f`` under ``root`` is what macOS leaves in a zip or on a foreign volume:
    an AppleDouble fork ("._s1.tif", a TIFF name with no TIFF in it) or anything in a
    "__MACOSX" folder. Never an image, whatever its suffix."""
    rel = f.relative_to(root)
    return rel.name.startswith("._") or "__MACOSX" in rel.parts


def find_files(
    root: Path, suffixes: set[str], directory_formats: Iterable[DirectoryFormat] = ()
) -> list[Path]:
    """Recursively find files with matching suffixes, in sorted order.

    A folder that one of ``directory_formats`` accepts (e.g. a Keyence BZ-X export,
    one volume stored as per-slice files) is one input: it is returned in place of
    the files inside it. The files of an OIF's "<name>.oif.files" companion folder
    are the OIF's planes, so they are not returned (the OIF is).
    """
    entries = [root, *(e for e in sorted(root.rglob("*")) if not is_apple_metadata(e, root))]
    folders = [d for d in entries if d.is_dir() and any(f.probe(d) for f in directory_formats)]
    skipped = folders + [d for d in entries if d.is_dir() and is_companion_folder(d)]
    files = [
        f
        for f in entries
        if f.is_file()
        and f.suffix.lower() in suffixes
        and not any(f.is_relative_to(d) for d in skipped)
    ]
    return sorted(folders + files)


def raw_stacks(folder: Path) -> list[Path]:
    """The raw stacks in ``folder``: its files of a volume format that can be opened
    (`opens`), which the PNG, JPEG or BMP images named after them are previews of
    (`preview_of`). A picture named after a raw file that cannot be opened is no
    preview: it is measured, never dropped for a file that is not."""
    return sorted(p for p in folder.iterdir() if p.suffix.lower() in VOLUME_SUFFIXES and opens(p))


def opens(f: Path) -> bool:
    """Whether the file ``f`` can be opened, as far as its folder shows: not empty, and an
    OIF with its data folder "<name>.oif.files" beside it (`is_companion_folder`)."""
    if not f.is_file() or f.stat().st_size == 0:
        return False
    owns = f.suffix.lower() in _COMPANION_FOLDER_OWNERS
    return not owns or f.with_name(f"{f.name}.files").is_dir()


def _unopened_namesakes(f: Path) -> list[Path]:
    """The raw files beside the picture ``f`` it is named after that cannot be opened
    (`opens`): its picture is measured in their place."""
    if f.suffix.lower() not in IMAGE_ONLY_SUFFIXES:
        return []
    beside = [p for p in f.parent.iterdir() if p.suffix.lower() in VOLUME_SUFFIXES]
    shut = [p for p in beside if p.is_file() and not opens(p)]
    return [p for p in shut if preview_of(f, [p]) is not None]


def _words(f: Path) -> list[str]:
    return re.findall(r"[^\W_]+", cli_conditions.file_stem(f).casefold())


def preview_of(image: Path, stacks: Iterable[Path]) -> Path | None:
    """The stack of ``stacks`` (`raw_stacks`, beside it) that ``image`` (a PNG, JPEG or
    BMP) is a preview of, by name: one whose name begins the image's ("s1.oib" for
    "s1 MIP.png"), else the one sharing most of its first words, at least two, and told
    from it by more than a replicate's number, letter or roman numeral (`_replicate`:
    "gel A raw.oib" for "gel A merge.png", never "day 3 1.tif" for "day 3 2.png" nor
    "gel c.tif" for "gel a.png"), and not by words put before the stack's own ("x no flow
    monolayer.png" is another sample than "x flow.oib", never its preview). None when no
    stack is so named: the image is a sample, measured, whatever else lies beside it."""
    if image.suffix.lower() not in IMAGE_ONLY_SUFFIXES:
        return None
    words = _words(image)

    def shared(stack: Path) -> int:
        other = _words(stack)
        if other and words[: len(other)] == other:
            return len(words) + 1  # the image's name begins with the stack's
        n = next((i for i, (a, b) in enumerate(zip(words, other)) if a != b), None)
        if n is None or n < 2:  # one name begins the other's, or fewer than two in common
            return 0
        if _replicate(words[n]) and _replicate(other[n]):
            return 0
        tail = other[
            n:
        ]  # the stack's own words, said again further on by the image: another sample
        said_again = any(words[i : i + len(tail)] == tail for i in range(n + 1, len(words)))
        return 0 if said_again else n

    best = max(stacks, key=shared, default=None)
    return best if best is not None and shared(best) else None


# A replicate's own word in a name: a number, one or two letters ("a", "B2") or a roman
# numeral ("ii", "iv").
_REPLICATE = re.compile(r"\d+|[^\W\d_]{1,2}\d*|[ivx]+", re.IGNORECASE)


def _replicate(word: str) -> bool:
    """Whether ``word`` (`_words`) may name a replicate: names told apart by such words
    are samples of one series, not a stack and its preview."""
    return _REPLICATE.fullmatch(word) is not None


# Lossily compressed formats: their pixels are not the ones imaged.
LOSSY_SUFFIXES = frozenset({".jpg", ".jpeg"})


def _picture_rank(f: Path) -> int:
    """Which copy of one picture is measured, lowest first: a microscope or TIFF file,
    a NumPy array, a lossless picture (PNG, BMP), then a lossy one (JPEG)."""
    suffix = f.suffix.lower()
    if suffix in LOSSY_SUFFIXES:
        return 3
    return 2 if suffix in IMAGE_ONLY_SUFFIXES else 1 if suffix == ".npy" else 0


def same_picture(files: Iterable[Path]) -> dict[Path, Path]:
    """The files that repeat another of ``files`` in the same folder under the same
    name in another format (a.png beside a.jpg), each mapped to the copy measured in
    its place (`_picture_rank`: lossless before lossy). A file that cannot be opened
    (`opens`) is nobody's copy, and none is its."""
    by_name: dict[tuple[Path, str], list[Path]] = {}
    for f in (f for f in files if not (f.is_file() and not opens(f))):
        by_name.setdefault((f.parent, cli_conditions.file_stem(f).casefold()), []).append(f)
    copies = {}
    for group in (g for g in by_name.values() if len(g) > 1):
        kept = min(group, key=lambda f: (_picture_rank(f), f.suffix.lower()))
        copies.update({f: kept for f in group if f != kept})
    return copies


def find_inputs(
    root: Path, suffixes: set[str], directory_formats: Iterable[DirectoryFormat] = ()
) -> tuple[list[Path], list[Path]]:
    """`find_files` without the images derived from raw data: ``(inputs, left out)``.

    Left out are the empty files (0 bytes: `is_empty`, nothing to read), the files
    inside an earlier output folder under ``root`` (one that
    holds a ``run_config.json``: its overlays and plots) and the PNG, JPEG or BMP
    images named after a raw stack beside them (`preview_of`: a microscope's preview or
    an exported render of it), so a preview is never measured beside its own stack, and
    a picture saved again under its name in another format (`same_picture`), so it is
    measured once, from its lossless copy.
    """
    listed = find_files(root, suffixes, directory_formats)
    empty = [f for f in listed if is_empty(f)]
    found = [f for f in listed if f not in set(empty)]
    stacks: dict[Path, list[Path]] = {}

    def derived(f: Path) -> bool:
        below_root = f.relative_to(root).parents[:-1]  # the folders between, not root
        if any((root / d / report.RUN_RECORD).is_file() for d in below_root):
            return True
        if f.suffix.lower() not in IMAGE_ONLY_SUFFIXES:
            return False
        if f.parent not in stacks:
            stacks[f.parent] = raw_stacks(f.parent)
        return preview_of(f, stacks[f.parent]) is not None

    left_out = [f for f in found if derived(f)]
    left_out += same_picture(f for f in found if f not in set(left_out))
    return [f for f in found if f not in set(left_out)], empty + left_out


def sample_stem(fpath: Path) -> str:
    """A sample's file name without its format, and its series and time point when it is
    one image of a file (`io.Frame`: "s1_s2", "s1_t3"), so each writes its own files."""
    series, frame = getattr(fpath, "series", None), getattr(fpath, "frame", None)
    return (
        fpath.stem
        + ("" if series is None else f"_s{series + 1}")
        + ("" if frame is None else f"_t{frame + 1}")
    )


def sample_name(fpath: Path) -> str:
    """A sample as its row names it: the file's name, with its time point when it has
    one ("s1.tif [t 3]")."""
    return getattr(fpath, "label", fpath.name)


def overlay_path(fpath: Path, input_root: Path, overlay_dir: Path) -> Path:
    """The QC overlay for ``fpath``, mirroring its subfolder under the input root so
    same-named files in different condition folders do not overwrite each other."""
    rel = fpath.relative_to(input_root).parent
    return overlay_dir / rel / f"{sample_stem(fpath)}_overlay.png"


def output_outside_input(input_path: Path, output_path: Path) -> Path:
    """``output_path``, refused when it is (inside) the input folder.

    Inputs are found recursively, so a rerun would read this tool's own overlay and
    plot images back in as samples.
    """
    if output_path.resolve().is_relative_to(input_path.resolve()):
        raise click.UsageError(
            f"--output {output_path} is inside the input folder {input_path}; a rerun "
            "would read its overlay/plot images as samples. Choose an output folder "
            "outside --input."
        )
    return output_path


def claim_output(output_path: Path, tool: str, overwrite: bool, mark: bool) -> list[Path]:
    """`report.claim_output_dir` for a quant command (a refusal is a usage error):
    delete the files an earlier run of ``tool`` wrote; return the paths deleted.
    ``mark`` (the run writes overlays as it measures) creates and marks the folder
    now (`report.mark_output_dir`), not only when it already exists.

    Only names this tool writes are touched (`report.QUANT_OUTPUTS`, any reported metric's
    ``_bar``/``_box`` PNG, the summary panel, ``*_overlay.png`` under ``overlays/``, the
    ``.tif`` label images under ``labels/``, ``run_config.json``), so an earlier run's
    results never sit next to this run's and nothing else in the folder is removed."""
    plot_dir = output_path / report.PLOTS_DIR
    owned = [
        plot_dir / f"{m}_{kind}.png"
        for m in {*report.METRICS_2D, *report.METRICS_3D}
        for kind in ("bar", "box")
    ]
    owned += [output_path / f for f in report.QUANT_OUTPUTS.values()]
    owned += [plot_dir / report.SUMMARY_PANEL, output_path / report.RUN_RECORD]
    owned += (output_path / report.OVERLAYS_DIR).rglob("*_overlay.png")
    owned += (output_path / report.LABELS_DIR).rglob("*.tif")
    removed = claim_folder(output_path, tool, owned, overwrite)
    if mark:
        report.mark_output_dir(output_path, tool)
    return removed


def claim_folder(
    output_path: Path, tool: str, owned: Iterable[Path], overwrite: bool
) -> list[Path]:
    """`report.claim_output_dir`, with a refusal raised as a usage error: delete the
    ``owned`` files an earlier run of ``tool`` wrote; return the paths deleted."""
    try:
        return report.claim_output_dir(output_path, tool, owned, overwrite)
    except ValueError as e:
        raise click.UsageError(str(e)) from e


def output_apart(input_path: Path, output_path: Path) -> Path:
    """``output_path``, refused when it is the folder that holds ``input_path`` or lies
    inside it (a folder input): outputs never go next to their input (DAT-2)."""
    out = output_path.resolve()
    if out == input_path.resolve().parent or out.is_relative_to(input_path.resolve()):
        raise click.UsageError(
            f"--output {output_path} would put the outputs next to the input {input_path}. "
            "Choose a separate output folder."
        )
    return output_path
