"""What the interface's fill reads from the server about a dataset, held to what the command
line makes of the same dataset (the same run, `conftest.Lab`):

  counts       the fill offers the stacks the dataset holds, and the files the CLI measured
  unreadable   an empty or damaged file is listed with a plain reason, a good one is not
  images       the fill can count a container's images before the run
  calibration  the server reads the file's own pixel size, and warns when there is none
  blanks       a file named as holding no dye is one the interface asks about (the served words)
  dyes         Live/Dead is chosen exactly when the channel names say a live and a dead dye
"""

from __future__ import annotations

from . import harness
from .generate import Item
from .invariants import RAW, _measured, _resolved, label

PICTURE_SUFFIXES = {".png", ".jpg", ".jpeg", ".bmp"}


def _fill(lab, run) -> harness.Fill:
    if run.fill is None:
        run.fill = harness.fill(lab.client, run.ds.root, run.analysis, lab.vocab, run.ds)
    return run.fill


def _headers(lab, fill: harness.Fill) -> dict[str, dict]:
    """The header check of every stack the fill offers, made once per fill."""
    if not fill.candidates:
        return {}
    if fill.headers is None:
        r = lab.client.post("/api/stack/headers", json={"paths": [str(p) for p in fill.candidates]})
        assert r.status_code == 200, r.text
        fill.headers = {h["path"]: h for h in r.json()}
    return fill.headers


def _offered(run, item: Item) -> bool:
    """Whether the analysis's fill offers this unit: a z-stack analysis reads no picture."""
    if run.analysis == "quant2d":
        return True
    return item.path.is_dir() or item.path.suffix.lower() not in PICTURE_SUFFIXES


def _planes_beside_images(run, item: Item) -> bool:
    """A folder of the planes of stacks with another image in it: the engine reads no stack of
    it (plane files beside other images are refused, never measured as samples), so the fill
    offers none, and says whose planes the files are (the listing's ``plane_of``)."""
    return item.path.is_dir() and any(o.path.parent == item.path for o in run.ds.items)


def counts(lab, run) -> list[str]:
    fill = _fill(lab, run)
    got = {p.resolve() for p in fill.candidates}
    out = []
    want = {
        i.path.resolve()
        for i in run.ds.items
        if _offered(run, i) and not _planes_beside_images(run, i)
    }
    out += [f"the fill does not offer {p.parent.name}/{p.name}" for p in sorted(want - got)]
    out += [
        f"the fill offers {p.parent.name}/{p.name}, no stack of the dataset"
        for p in sorted(got - want)
    ]
    if run.analysis in ("quant2d", "quant3d") and run.config:  # and the CLI measured the same
        cli = _measured(run) | _resolved(
            x["file"] for x in run.config.get("left_out_auto", []) if x["why"] == "empty"
        )
        out += [f"the CLI measured {p.name}, the fill does not offer it" for p in sorted(cli - got)]
        out += [
            f"the fill offers {p.name}, the CLI does not account for it" for p in sorted(got - cli)
        ]
    return out


def unreadable(lab, run) -> list[str]:
    fill = _fill(lab, run)
    heads = _headers(lab, fill)
    out = []
    for item in run.ds.items:
        h = heads.get(str(item.path))
        if h is None or not _offered(run, item):
            continue
        if item.kind in ("empty", "corrupt"):
            if h["state"] != "unreadable":
                out.append(f"{label(item)} is {item.kind}; the header check says {h['state']!r}")
            elif not h["reason"].strip() or RAW.search(h["reason"]):
                out.append(f"{label(item)}: the reason is {h['reason']!r}")
        elif h["state"] == "unreadable":
            out.append(f"{label(item)} reads fine and is listed unreadable: {h['reason']}")
    return out


def images(lab, run) -> list[str]:
    """The header check counts the images each offered input holds (a container's series, a
    folder's stacks), which the run measures as samples (a manifest analysis as stacks)."""
    heads = _headers(lab, _fill(lab, run))
    held: dict[str, tuple[Item, int]] = {}
    for item in run.ds.items:
        if item.readable and _offered(run, item):
            first, n = held.get(str(item.path), (item, 0))
            held[str(item.path)] = (first, n + item.n_images)
    return [
        f"{label(item)} holds {n} images and the header check counts {heads[path]['series']}"
        for path, (item, n) in held.items()
        if path in heads and heads[path]["state"] != "unreadable" and heads[path]["series"] != n
    ]


def _first_readable(run) -> Item | None:
    return next(
        (i for i in run.ds.items if i.readable and not i.path.is_dir() and _offered(run, i)), None
    )


def calibration(lab, run) -> list[str]:
    item = _first_readable(run)
    if item is None:
        return []
    r = lab.client.get("/api/stack/meta", params={"path": str(item.path)})
    if r.status_code != 200:
        return [f"{label(item)}: the stack's meta is refused: {r.text[:120]}"]
    meta = r.json()
    z, y, x = meta["voxel_size_um"]
    out = []
    want_xy = 1.0 if item.px_um is None else item.px_um
    for axis, value in (("y", y), ("x", x)):
        if abs(value - want_xy) > 1e-3 * max(want_xy, 1):
            out.append(
                f"{label(item)}: the server reads {axis} = {value} µm, the file says {want_xy}"
            )
    if run.ds.ndim == 3 and abs(z - (item.z_um or 1.0)) > 1e-3 * max(item.z_um or 1.0, 1):
        out.append(f"{label(item)}: the server reads z = {z} µm, the file says {item.z_um}")
    if (item.px_um is None) and not any(
        "calibration" in w or "pixel" in w for w in meta["warnings"]
    ):
        out.append(f"{label(item)}: no pixel size in the file and the server warns of none")
    return out


def blanks(lab, run) -> list[str]:
    """A blank is asked about (or taken) by its name; a sample is never taken for one."""
    out = []
    for item in run.ds.items:
        if item.path.is_dir():  # a folder of planes is named for no file
            continue
        kind = harness.blank_kind(item.path.stem, lab.vocab)
        if item.kind == "blank" and kind == "no":
            out.append(
                f"{label(item)} holds no dye and its name is not read as a blank, or asked about"
            )
        if item.kind == "sample" and kind == "yes":
            out.append(f"{label(item)} is a sample and its name says blank")
    return out


def dyes(lab, run) -> list[str]:
    """Live/Dead is chosen by the dyes the channel names say: the server's note on a stack
    is empty exactly then, and the Live/Dead run agrees with it."""
    spec = run.ds.spec
    item = _first_readable(run)
    if item is None or spec.fmt not in ("ome", "ome_multi") or spec.chan.n < 2:
        return []
    meta = lab.client.get("/api/stack/meta", params={"path": str(item.path)}).json()
    note = meta["live_dead_note"]
    out = []
    if (note == "") != spec.chan.live_dead:
        out.append(
            f"{spec.chan.names}: live/dead named is {spec.chan.live_dead}, the note says {note!r}"
        )
    if run.analysis == "viability" and run.ran:
        refused = "no channel name identifies" in run.output
        if refused and "cannot be measured" not in note and note != "":
            out.append(f"the server says {note!r}, the run refuses to take the channels")
        if not refused and "cannot be measured" in note:
            out.append(f"the server says {note!r}, the run measured the stack")
    return out


GUI = {
    "counts": counts,
    "unreadable": unreadable,
    "images": images,
    "calibration": calibration,
    "blanks": blanks,
    "dyes": dyes,
}
