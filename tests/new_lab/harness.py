"""Run a generated dataset through an analysis and through the interface's server, and read
back what a run left: its console text, its record and its tables.

The interface's fill (which folders are conditions, which files are blanks) lives in the
browser's code, which a pytest cannot run, so `fill` restates it over the server's own routes
(`/api/files`, `/api/vocabulary`) and `blank_kind` restates `gui/src/lib/names.ts`'s reading of
a file name against the served blank words. Both are stand-ins: what they conclude about the
server and the engine holds; their own faithfulness is the interface's tests' to hold.
"""

from __future__ import annotations

import json
import re
import warnings
from dataclasses import dataclass, field
from pathlib import Path

import pandas as pd
from click.testing import CliRunner

from fluorostats import sample_names
from fluorostats.cli import cli

from .generate import Dataset, Spec, make

ANALYSES = ("quant2d", "quant3d", "depth", "domains", "viability")
MANIFEST = ("depth", "domains", "viability")
# the per-sample table each analysis writes
TABLES = {
    "quant2d": "per_file.csv",
    "quant3d": "per_file.csv",
    "depth": "auc_per_stack.csv",
    "domains": "domains_per_stack.csv",
    "viability": "viability_per_stack.csv",
}
# quicker runs: no figures where the command lets them be skipped; sizes that fit tiny arrays
QUANT_FAST = ["--no-plots", "--no-overlays", "--workers", "1", "--min-size", "5", "--sigma", "0"]


# ---------------------------------------------------------------------------------------
# the interface's reading of a file name (gui/src/lib/names.ts), over the served words
# ---------------------------------------------------------------------------------------

_LETTER = r"[^\W\d_]"


def _js(pattern: str) -> str:
    """A JavaScript regular expression of the vocabulary files as Python's: ``\\p{L}`` is a
    letter, ``\\p{N}`` a digit."""
    return pattern.replace(r"\p{L}", _LETTER).replace(r"\p{N}", r"\d")


def _either(words: list[str]) -> str:
    return "(?:" + "|".join(_js(w) for w in words) + ")"


def _whole(words: list[str], end: str = "") -> re.Pattern[str]:
    return re.compile(rf"(?<![^\W_])({_either(words)})(?!{_LETTER}){end}", re.IGNORECASE)


def blank_kind(stem: str, vocab: dict) -> str:
    """How the interface reads a file name: "yes" when it says no dye ("blank 2", "no fluo"),
    "maybe" when it may (a word that also names something else, a dye left out, a lone "control"),
    else "no". It takes "yes" for a blank, asks about "maybe", and measures "no" as a sample."""
    words, dyes = vocab["blank_words"], vocab["dyes"]
    without = rf"{_either(words['without'])}[\s_-]?"
    says = [*words["blank"], f"{without}{_either(words['without_dye'])}"]
    names = [*dyes["live"]["dyes"], *dyes["dead"]["dyes"], *dyes["signal"]]
    blank = _whole(says, rf"(?![-'’]{_LETTER})")
    unspaced = re.compile("|".join(words["blank_unspaced"]))
    maybe = _whole([*words["maybe"], *says, f"{without}{_either(names)}"])
    lone = re.compile(rf"^\s*{_either(words['control'])}\s*$", re.IGNORECASE)
    if blank.search(stem) or unspaced.search(stem):
        return "yes"
    return "maybe" if maybe.search(stem) or lone.search(stem) else "no"


# ---------------------------------------------------------------------------------------
# the fill: a folder as conditions
# ---------------------------------------------------------------------------------------


@dataclass
class Fill:
    """What the interface's fill makes of a dataset folder for one analysis."""

    manifest: dict
    stacks: list[Path] = field(default_factory=list)  # every file put in a condition as a sample
    blanks: list[Path] = field(default_factory=list)  # put in a condition as its blank
    asked: list[Path] = field(default_factory=list)  # named as a blank only maybe: asked about
    left_out: dict[Path, str] = field(default_factory=dict)  # file -> why it is in no condition
    # every stack (or image) the server's listing offers
    candidates: list[Path] = field(default_factory=list)
    headers: dict[str, dict] | None = None  # the server's header check of the candidates, once made

    @property
    def groups(self) -> list[dict]:
        return self.manifest["groups"]


def listing(client, folder: Path) -> list[dict]:
    r = client.get("/api/files", params={"path": str(folder)})
    assert r.status_code == 200, r.text
    return r.json()["entries"]


def _pictures(entries: list[dict]) -> list[dict]:
    """The single pictures (PNG, JPEG, BMP) a listing shows, which no z-stack analysis reads."""
    return [e for e in entries if e["kind"] == "image" and not e["derived"] and not e["label_of"]]


def _holds_stacks(e: dict) -> bool:
    """A folder of the planes of several stacks: a folder of stacks, as a condition folder is."""
    return e["kind"] == "volume" and e["stacks"] > 1


def _offered(entries: list[dict], images: bool) -> list[dict]:
    """The entries a fill takes for stacks: volumes (and, for a 2D analysis, pictures), never
    a preview saved beside a raw file, a label image's partner, a plane of a stack saved plane
    by plane beside other images or a folder of several stacks."""
    kinds = {"volume", "image"} if images else {"volume"}
    return [
        e
        for e in entries
        if e["kind"] in kinds
        and not (e["derived"] or e["label_of"] or e["plane_of"] or _holds_stacks(e))
    ]


def _opened(client, e: dict) -> list[dict]:
    """What opening the folder ``e`` lists: its entries, or for a folder of several stacks the
    folder itself, the one input the run reads as each of its stacks."""
    return [{**e, "stacks": 1}] if _holds_stacks(e) else listing(client, Path(e["path"]))


def fill(client, root: Path, analysis: str, vocab: dict, truth: Dataset) -> Fill:
    """The interface's fill of ``root`` for ``analysis``: first-level folders are conditions
    (a flat folder is split by file names), a name that says blank is that condition's blank
    (for an analysis that takes blanks), a name that may is asked about (the answer is the
    dataset's own truth: a user knows), files beside the folders are left out."""
    takes_blanks = analysis in ("depth", "domains")
    top = listing(client, root)
    folders = [e for e in top if e["kind"] == "folder" or _holds_stacks(e)]
    parts: list[tuple[str, list[dict]]] = []
    pictures = _pictures(top) if analysis != "quant2d" else []
    for f in sorted(folders, key=lambda e: e["name"]):
        entries = _opened(client, f)
        pictures += _pictures(entries) if analysis != "quant2d" else []
        mine = _offered(entries, analysis == "quant2d")
        if mine:
            parts.append((f["name"], mine))
    loose = _offered(top, analysis == "quant2d")
    out = Fill(manifest={"groups": []})
    # a picture is no z-stack: the fill says so (its "pictures only" note), it never drops one unsaid
    out.left_out = {Path(e["path"]): "a single picture, not a z-stack" for e in pictures}
    out.candidates = [Path(e["path"]) for _, es in parts for e in es] + [
        Path(e["path"]) for e in loose
    ]
    truth_blank = {i.path.resolve() for i in truth.of_kind("blank")}

    def sort_blanks(entries: list[dict]) -> tuple[list[Path], list[Path]]:
        """``(samples, blanks)``: a name that says blank, or may, is asked about (a user
        answers from what is true); a blank an analysis takes none of is left out."""
        samples, blanks = [], []
        for e in entries:
            p = Path(e["path"])
            kind = blank_kind(sample_names.stem_of(p), vocab)
            if kind != "no":
                out.asked.append(p)
                kind = "yes" if p.resolve() in truth_blank else "no"
            if kind == "yes" and not takes_blanks:
                out.left_out[p] = "a blank (no dye): this analysis takes none"
            elif kind == "yes":
                blanks.append(p)
            else:
                samples.append(p)
        return samples, blanks

    made: list[tuple[str, list[Path], list[Path]]] = []  # name, samples, blanks
    if parts:
        out.left_out |= {Path(e["path"]): "beside the condition folders" for e in loose}
        made = [(name, *sort_blanks(entries)) for name, entries in parts]
    elif loose:  # a flat folder: its blanks are told first, then its file names make the conditions
        samples, blanks = sort_blanks(loose)
        split = sample_names.split_by_name([p.name for p in samples])
        by_name = {p.name: p for p in samples}
        groups = (
            [(c, [by_name[m] for m in members]) for c, members in split]
            if split
            else [(root.name, samples)]
        )
        made = [(name, members, blanks) for name, members in groups]  # blanks go to every condition
    for name, samples, blanks in made:
        out.stacks += samples
        out.blanks += [b for b in blanks if b not in out.blanks]
        group: dict = {"name": name, "stacks": [{"label": s.stem, "path": str(s)} for s in samples]}
        if blanks:
            group["background"] = [str(b) for b in blanks]
        if samples:
            out.manifest["groups"].append(group)
    return out


# ---------------------------------------------------------------------------------------
# a run
# ---------------------------------------------------------------------------------------


@dataclass
class Run:
    analysis: str
    ds: Dataset
    fill: Fill | None
    exit_code: int | None  # None: nothing was run (the fill found nothing to measure)
    output: str
    exception: BaseException | None
    out_dir: Path
    config: dict
    rows: pd.DataFrame | None
    failures: list[dict]

    @property
    def ran(self) -> bool:
        return self.exit_code is not None

    @property
    def notes(self) -> list[dict]:
        return list(self.config.get("notes") or [])


def _read_rows(analysis: str, out: Path) -> pd.DataFrame | None:
    path = out / TABLES[analysis]
    if not path.is_file():
        found = sorted(out.glob("*per_stack*.csv")) + sorted(out.glob("*per_file*.csv"))
        path = found[0] if found else path
    return pd.read_csv(path) if path.is_file() else None


def _failures(out: Path) -> list[dict]:
    path = out / "failures.csv"
    return pd.read_csv(path).to_dict("records") if path.is_file() else []


def cli_args(analysis: str, root: Path, out: Path, ds: Dataset, manifest: Path | None) -> list[str]:
    if analysis in MANIFEST:
        return [analysis, str(manifest), "--output", str(out), "--workers", "1"]
    args = [analysis, "--input", str(root), "--output", str(out), *QUANT_FAST]
    if analysis == "quant3d":
        args.append("--no-skeleton")
    if ds.flat:
        args += ["--condition-from", "filename"]
    return args


def invoke(analysis: str, ds: Dataset, out: Path, made: Fill | None, manifest: Path | None) -> Run:
    """Run ``analysis`` on the dataset (its folder, or its manifest) and read back what it left."""
    with warnings.catch_warnings(record=True):  # a run's notes are in its record, not the test log
        res = CliRunner().invoke(cli, cli_args(analysis, ds.root, out, ds, manifest))
    config_path = out / "run_config.json"
    config = json.loads(config_path.read_text(encoding="utf-8")) if config_path.is_file() else {}
    exc = res.exception if not isinstance(res.exception, SystemExit) else None
    return Run(
        analysis, ds, made, res.exit_code, res.output, exc, out, config,
        _read_rows(analysis, out), _failures(out),
    )  # fmt: skip


def run_case(analysis: str, spec: Spec, base: Path, client, vocab: dict) -> Run:
    """Write the dataset of ``spec`` under ``base`` and run ``analysis`` on it: a quant
    command on the folder, the others on the manifest the fill makes of it."""
    key = f"{analysis}-{spec.key}"
    root, out = base / key / "in", base / key / "out"
    ds = make(spec, root, 2 if analysis == "quant2d" else 3)
    made, manifest = None, None
    if analysis in MANIFEST:
        made = fill(client, root, analysis, vocab, ds)
        if not made.groups:
            return Run(analysis, ds, made, None, "", None, out, {}, None, [])
        manifest = base / key / "manifest.json"
        # depth draws its figures always; the others only when asked, and a grid does not
        extra = {} if analysis == "depth" else {"figures": False}
        body = {**made.manifest, "output_dir": str(out), **extra}
        manifest.write_text(json.dumps(body), encoding="utf-8")
    return invoke(analysis, ds, out, made, manifest)


NOTHING = {
    "an empty folder": {},
    "only 0-byte files": {"A/a.tif": b"", "A/b.tif": b""},
    "only notes": {"A/notes.txt": b"imaged on the second day\n"},
}


def run_nothing(analysis: str, kind: str, base: Path) -> Run:
    """``analysis`` on a folder with nothing to measure in it (`NOTHING`)."""
    root = base / f"{analysis}-nothing-{list(NOTHING).index(kind)}" / "in"
    root.mkdir(parents=True)
    for name, data in NOTHING[kind].items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_bytes(data)
    ds = Dataset(root, Spec(), 2 if analysis == "quant2d" else 3)
    return invoke(analysis, ds, root.parent / "out", None, None)
