"""The invariants every new-lab run must keep, each a function of a finished `Run` that returns
the problems it finds (an empty list: it holds).

  plain          no traceback, no raw exception text, no unhandled exception
  refusal        exit 0, or a refusal that is plain and names what to do
  accounted      every input unit is measured, failed (and said) or left out with a reason
  noted          each fallback a run makes (channel by position or elimination, calibration
                 guessed, planes read as z, container's images read as samples) is a note in
                 run_config.json naming the file
  calibration    the pixel size read is the file's own, or the default with its source said
  units          a run's text says µm only when its files were calibrated, px only when not
  series         a container of N images gives N samples
  blank          a file whose name says it holds no dye is never measured as a sample unsaid
  conditions     the conditions of the outputs are the folders' (or file names') own words
  plane_files    the plane files of several stacks in one folder are not measured one by one
"""

from __future__ import annotations

import ast
import re
import unicodedata
from pathlib import Path

from .generate import Item
from .harness import Run

SIGNAL_ANALYSES = ("quant2d", "quant3d", "depth", "domains")

# raw exception text: a traceback, or a class name or library internals in a message
RAW = re.compile(
    r"Traceback \(most recent|\b[A-Za-z]+(?:Error|Exception)\b|object has no attribute|NoneType"
    r"|ndarray|\bnumpy\.|\btifffile\.|index \d+ is out of bounds|not subscriptable|unhashable"
)
# words that name what to do (or where to do it)
FIX = re.compile(
    r"(?i)\b(put|use|set|choose|pass|give|name|rename|remove|leave|export|re-?save|save|install|"
    r"check|move|open|convert|list|add|try|run|ask|instead|--[a-z-]+|measure it with|"
    r"needs?|must|should|expects?|requires?)\b"
)


def _text(run: Run) -> str:
    """Everything a person reads of a run: its console, the reasons of its failures and its notes."""
    parts = [run.output]
    parts += [str(f.get("error", "")) for f in run.config.get("failures", [])]
    parts += [str(n.get("text", "")) for n in run.notes]
    return "\n".join(parts)


def label(item: Item) -> str:
    """How a run's notes name a file: its folder and name."""
    return f"{item.path.parent.name}/{item.path.name}"


def _resolved(paths) -> set[Path]:
    return {Path(p).resolve() for p in paths}


def _measured(run: Run) -> set[Path]:
    """The files a run read (or tried to), from its record."""
    files = run.config.get("files_read", {})
    return _resolved([*files.get("files", []), *files.get("stacks", [])])


def _items(run: Run) -> list[Item]:
    """The dataset's units a run is held to: every one, unless a layout is refused whole."""
    return [] if _refused_whole(run) else list(run.ds.items)


def _refused_whole(run: Run) -> bool:
    """Plane files of several stacks in one folder: no unit of them is a stack, so the
    dataset is held to a plain refusal (quant3d) or to the listing's counts, never a unit each."""
    return run.ds.refused_by_quant3d


def results(run: Run) -> bool:
    """Whether the run produced a record (it measured something)."""
    return bool(run.config)


# ---------------------------------------------------------------------------------------
# plain, refusal
# ---------------------------------------------------------------------------------------


def plain(run: Run) -> list[str]:
    out = []
    if run.exception is not None:
        out.append(f"unhandled {type(run.exception).__name__}: {str(run.exception)[:120]}")
    for line in _text(run).splitlines():
        if RAW.search(line):
            out.append(f"raw exception text: {line.strip()[:160]}")
    return list(dict.fromkeys(out))


def _error_block(output: str) -> str:
    """The refusal's own words: its "Error:" message and the lines just before it (never
    click's own "Usage" and "Try --help" lines)."""
    lines = [
        ln for ln in output.strip().splitlines()
        if ln.strip() and not ln.startswith(("Usage:", "Try '"))
    ]  # fmt: skip
    at = max((i for i, ln in enumerate(lines) if ln.startswith("Error:")), default=len(lines) - 1)
    return "\n".join(lines[max(0, at - 3) : at + 4])


def refusal(run: Run) -> list[str]:
    """A run that gave no results (exit other than 0, nothing measured) says plainly why and what to do."""
    if not run.ran or run.exit_code == 0 or run.rows is not None:
        return []
    block = _error_block(run.output)
    if not block.strip():
        return [f"exit {run.exit_code} with no message"]
    if not FIX.search(re.sub(r"/\S+", "", block)):  # the words of the message, never a folder's
        return [f"a refusal that names no fix: {block.splitlines()[-1].strip()[:160]}"]
    return []


# ---------------------------------------------------------------------------------------
# accounted
# ---------------------------------------------------------------------------------------


def accounted(run: Run) -> list[str]:
    """Count files in against files accounted for: no input unit is silently dropped."""
    if not run.ran or not results(run):
        return []
    out = []
    items = _items(run)
    if run.analysis in ("quant2d", "quant3d"):
        c = run.config
        seen = _measured(run) | _resolved(x["file"] for x in c.get("left_out_auto", []))
        seen |= _resolved(c.get("blanks_left_out", [])) | _resolved(
            c.get("label_images_left_out", [])
        )
        gone = [i for i in items if i.path.resolve() not in seen]
        out += [f"{label(i)} ({i.kind}) is in no list of the record" for i in gone]
        out += [
            f"{p.name} is no image or stack and is not named" for p in run.ds.others
            if p.name not in run.output
        ]  # fmt: skip
        return out
    manifest = {Path(s["path"]).resolve() for g in run.fill.groups for s in g["stacks"]}
    seen = _measured(run)
    out += [f"{label(i)} is in the fill's manifest but not in the record" for i in items
            if i.path.resolve() in manifest and i.path.resolve() not in seen]  # fmt: skip
    failed = {(f.get("condition"), f.get("stack")) for f in run.config.get("failures", [])}
    rows = run.rows
    for g in run.fill.groups:
        for s in g["stacks"]:
            has = (
                rows is not None
                and ((rows["group"] == g["name"]) & (rows["stack"] == s["label"])).any()
            )
            if not has and (g["name"], s["label"]) not in failed and run.exit_code == 0:
                out.append(f"{g['name']}/{s['label']} has no row and no failure")  # fmt: skip
    return out


def fill_accounts(run: Run) -> list[str]:
    """The fill puts every unit of the dataset in a condition or says why it is in none."""
    if run.fill is None:
        return []
    placed = _resolved([*run.fill.stacks, *run.fill.blanks, *run.fill.left_out])
    return [
        f"{label(i)} ({i.kind}) is in no condition and is not listed as left out"
        for i in run.ds.items
        if i.path.resolve() not in placed and not _refused_whole(run)
    ]


# ---------------------------------------------------------------------------------------
# noted
# ---------------------------------------------------------------------------------------


def _channel_fallback(run: Run) -> str | None:
    """How this dataset's channel is found when no name shows it: "position" (a guess),
    "elimination" (the one that is no nuclear stain), or None when a name (or a single channel,
    or a refusal) settles it. A format with no channel names leaves a position."""
    spec = run.ds.spec
    chan, kept = spec.chan, spec.fmt in ("ome", "ome_multi")
    if chan.n == 1:
        return None
    if run.analysis in SIGNAL_ANALYSES:
        if not kept:
            return "position"
        return None if chan.signal == "name" else chan.signal
    if kept and (chan.live_dead or chan.annexin or chan.signal == "elimination"):
        return None  # Live/Dead by name, or refused (no live channel to take)
    return "position"


def _has_note(run: Run, prefix: str, item: Item) -> bool:
    if prefix == "channel" and run.analysis == "viability":  # Live/Dead's own record of a guess
        flags = run.config.get("channel_flags", [])
        if any(f["stack"] == item.path.stem for f in flags):
            return True
    return any(
        n["code"].startswith(prefix) and label(item) in n["text"] and item.path.name in n["text"]
        for n in run.notes
    )


def noted(run: Run) -> list[str]:
    """Each fallback is a recorded note naming the file it was made for."""
    if not run.ran or not results(run):
        return []
    out = []
    measured = _measured(run)
    fallback = _channel_fallback(run)
    for item in _items(run):
        if item.path.resolve() not in measured or not item.readable:
            continue
        need: list[tuple[str, str]] = []
        if fallback:
            need.append(("channel", f"the channel was taken by {fallback}"))
        calibrated = item.px_um is not None and (run.ds.ndim == 2 or item.z_um is not None)
        if not calibrated:
            need.append(("uncalibrated", "the pixel size was guessed"))
        if run.ds.ndim == 3 and item.unlabelled_planes:
            need.append(("planes_unsaid", "planes were read as z-slices unasked"))
        if item.n_images > 1:
            need.append(("series", f"{item.n_images} images were read from one file"))
        for prefix, what in need:
            if not _has_note(run, prefix, item):
                out.append(f"{label(item)}: {what}, with no '{prefix}' note naming the file")
    return out


# ---------------------------------------------------------------------------------------
# calibration and units
# ---------------------------------------------------------------------------------------


def _tuple(text: str) -> tuple[float, ...]:
    return tuple(float(x) for x in ast.literal_eval(str(text)))


def calibration(run: Run) -> list[str]:
    """The pixel size in the table is the file's own, or 1 with its source "default"."""
    rows = run.rows
    if rows is None or run.analysis not in ("quant2d", "quant3d", "depth", "viability"):
        return []
    out = []
    for item in _items(run):
        if not item.readable:
            continue
        mine = _rows_of(run, item)
        if mine.empty:
            continue
        r = mine.iloc[0]
        if run.analysis == "viability":  # its table keeps the pixel size (xy)
            want = item.px_um if item.px_um is not None else 1.0
            if abs(float(r["px_um"]) - want) > 1e-3 * max(want, 1):
                out.append(f"{label(item)}: pixel {r['px_um']} µm, the file says {want}")
            if (item.px_um is None) != ("y:default" in str(r["voxel_size_source"])):
                out.append(f"{label(item)}: source {r['voxel_size_source']!r}, file y={item.px_um}")
            continue
        if run.analysis == "depth":
            z, source = float(r["voxel_z_um"]), str(r.get("voxel_size_source", ""))
            want = item.z_um if item.z_um is not None else 1.0
            if abs(z - want) > 1e-3 * max(want, 1):
                out.append(f"{label(item)}: z-step {z} µm, the file says {want}")
            if (item.z_um is None) != ("z:default" in source):
                out.append(f"{label(item)}: z source says {source!r}, file z={item.z_um}")
            continue
        size, source = _tuple(r["voxel_size_um"]), str(r["voxel_size_source"])
        for axis, value in zip("zyx"[-len(size) :], size):
            truth = item.z_um if axis == "z" else item.px_um
            want = 1.0 if truth is None else truth
            if abs(value - want) > 1e-3 * max(want, 1):
                out.append(f"{label(item)}: {axis} {value} µm, the file says {want}")
            if (truth is None) != (f"{axis}:default" in source):
                out.append(f"{label(item)}: {axis} source says {source!r}, file {axis}={truth}")
    return out


def units(run: Run) -> list[str]:
    """µm in a run's text only when its files were calibrated, px only when not."""
    if not run.ran or run.rows is None:
        return []
    items = [i for i in run.ds.items if i.readable]
    if not items:
        return []
    lines = [
        ln for ln in run.output.splitlines()
        if not ln.startswith(("note:", "warning:")) and "per pixel" not in ln
    ]  # fmt: skip
    if run.analysis == "quant2d" or run.analysis == "quant3d":
        return []  # their tables carry no unit text in the console
    # depth's lengths are along z, the others' (structure sizes, pixel sizes) across the field
    if run.analysis == "depth":
        calibrated = all(i.z_um is not None for i in items)
    else:
        calibrated = all(i.px_um is not None for i in items)
    bad = []
    for ln in lines:
        if re.search(r"\d\s*µm\b", ln) and not calibrated:
            bad.append(f"µm on uncalibrated data: {ln.strip()[:140]}")
        if re.search(r"\d\s*px\b", ln) and calibrated:
            bad.append(f"px on calibrated data: {ln.strip()[:140]}")
    return bad


# ---------------------------------------------------------------------------------------
# series, blanks, conditions
# ---------------------------------------------------------------------------------------


def _rows_of(run: Run, item: Item):
    rows = run.rows
    if run.analysis in ("quant2d", "quant3d"):
        name = item.path.name
        same = rows["file"].astype(str).map(lambda f: f == name or f.startswith(f"{name} ["))
        if not item.loose and not run.ds.flat:  # a flat folder's conditions are read from names
            same &= rows["condition"].astype(str).map(_nfc) == _nfc(item.condition)
        return rows[same]
    stem = item.path.stem
    same = rows["stack"].astype(str).map(lambda s: s == stem or s.startswith(f"{stem} ["))
    if not run.ds.flat:
        same &= rows["group"].astype(str).map(_nfc) == _nfc(item.condition)
    return rows[same]


def _nfc(s: str) -> str:
    return unicodedata.normalize("NFC", s)


def series(run: Run) -> list[str]:
    """A file of N images is N samples."""
    if run.rows is None:
        return []
    out = []
    for item in _items(run):
        if item.n_images > 1 and item.readable:
            got = len(_rows_of(run, item))
            if got != item.n_images:
                out.append(
                    f"{label(item)} holds {item.n_images} images, the table has {got} sample(s)"
                )
    return out


BLANKY = re.compile(r"(?i)blank|no dye|no-dye|noise|no signal|unstained|background|control")


def blank(run: Run) -> list[str]:
    """A file named as holding no dye is not measured as a sample without a word."""
    if run.rows is None:
        return []
    out = []
    text_lines = _text(run).splitlines()
    for item in _items(run):
        if item.kind != "blank":
            continue
        if run.analysis in ("quant2d", "quant3d"):
            measured = item.path.resolve() in _measured(
                run
            ) and item.path.resolve() not in _resolved(run.config.get("blanks_left_out", []))
        else:
            measured = not _rows_of(run, item).empty
        if not measured:
            continue
        stem = item.path.stem
        said = any(stem in ln and BLANKY.search(ln.replace(stem, "")) for ln in text_lines)
        if not said:
            out.append(f"{label(item)} has no dye and is measured as a sample, unsaid")
    return out


def conditions(run: Run) -> list[str]:
    """The conditions of the table are the folder names (or the file names' groups) as written."""
    rows = run.rows
    if rows is None:
        return []
    col = "condition" if run.analysis in ("quant2d", "quant3d") else "group"
    got = {_nfc(str(c)) for c in rows[col].unique()}
    want = {_nfc(c) for c in run.ds.conditions if c}
    loose = any(i.loose for i in run.ds.items)
    missing = want - got
    extra = got - want - ({_nfc(run.ds.root.name)} if loose else set())
    if run.ds.flat:  # a name that is no replicate of another (a blank) may stand alone
        extra = set()
    return [f"conditions missing from the table: {sorted(missing)}"] * bool(missing) + [
        f"conditions in the table that no folder is: {sorted(extra)}"
    ] * bool(extra)


def plane_files(run: Run) -> list[str]:
    """Plane files of several stacks in one folder are no samples of their own: a run reads
    them as the stacks they are, or refuses (a table with a row for each plane file is neither)."""
    if run.ds.refused_by_quant3d and run.rows is not None:
        stacks = len(run.ds.items)
        if len(run.rows) != stacks:
            return [f"{len(run.rows)} samples measured from {stacks} stacks of plane files"]
    return []


INVARIANTS = {
    "plain": plain,
    "refusal": refusal,
    "accounted": accounted,
    "fill_accounts": fill_accounts,
    "noted": noted,
    "calibration": calibration,
    "units": units,
    "series": series,
    "blank": blank,
    "conditions": conditions,
    "plane_files": plane_files,
}
