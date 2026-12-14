"""The known defects of the grid, each the cases that break one invariant today.

A case that breaks an invariant is marked ``xfail(strict=True)`` naming the defect (TST-4
exception, see the package's docstring): fixing the defect makes the case pass, which strict
turns into a failure, and the fix removes the entry here. A case that breaks an invariant and is
in no entry fails as a new defect.

Each entry says which cases it covers from the case's spec alone (what a dataset is made of
decides whether it breaks), so the entry is the defect's description and its reach in one place.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

import pytest

from .generate import CALIBRATED_XY, CALIBRATED_Z, NAMINGS, PICTURES, Spec


@dataclass(frozen=True)
class Defect:
    id: str
    invariant: str  # "cli:<name>" (invariants.py) or "gui:<name>" (gui_invariants.py)
    where: Callable[[str, Spec], bool]
    reason: str


QUANT = ("quant2d", "quant3d")
MANIFEST = ("depth", "domains", "viability")


def _pictures(spec: Spec) -> bool:
    return spec.fmt in PICTURES


def _damaged(spec: Spec) -> bool:
    return spec.layout == "bad_files"


def _several_planes(spec: Spec) -> bool:
    return spec.fmt == "planes_multi"


def _has_blank(spec: Spec) -> bool:
    return NAMINGS[spec.naming].blank is not None


def _lacks_the_words(spec: Spec) -> bool:
    """Blanks named in German, French or Spanish: words blank_words.json does not list."""
    return spec.naming in ("de", "fr", "es")


def _live_dead_refused(spec: Spec) -> bool:
    """Live/Dead has nothing to measure: one channel, or names that leave no live channel."""
    keeps_names = spec.fmt in ("ome", "ome_multi")
    chan = spec.chan
    return (
        chan.n < 2
        or _several_planes(spec)
        or (keeps_names and (chan.annexin or chan.signal == "elimination"))
    )


def _measures(analysis: str, spec: Spec) -> bool:
    """Whether the run measures something (and so has a table to hold to the invariants)."""
    if _pictures(spec):
        return analysis == "quant2d"
    if _several_planes(spec):
        return analysis == "domains"
    return not (analysis == "viability" and _live_dead_refused(spec))


def _channel_by_elimination(analysis: str, spec: Spec) -> bool:
    return (
        analysis != "viability"
        and spec.fmt in ("ome", "ome_multi")
        and spec.chan.n > 1
        and spec.chan.signal == "elimination"
        and _measures(analysis, spec)
    )


def _container_first_only(analysis: str, spec: Spec) -> bool:
    return analysis in MANIFEST and spec.fmt == "ome_multi" and _measures(analysis, spec)


DEFECTS: tuple[Defect, ...] = (
    Defect(
        "RAW-FAILURE-TEXT", "cli:plain",
        lambda a, s: a in QUANT and _damaged(s) and not _several_planes(s),
        "a damaged file is reported as 'ValueError: <file>: the file is truncated or damaged', "
        "in the console, failures.csv and run_config.json: the exception's class leaks into the message",
    ),
    Defect(
        "REFUSE-PICTURES", "cli:refusal",
        lambda a, s: a == "quant3d" and _pictures(s) and not _damaged(s),
        "quant3d on pictures only says 'No volume files found' after listing the pictures it "
        "left out; it never says what to do (a z-stack run reads no picture: use quant2d)",
    ),
    Defect(
        "REFUSE-NOTHING", "cli:nothing", lambda a, kind: True,
        "an empty folder, a folder of 0-byte files or of notes only is refused with 'No image/volume "
        "files found in <folder>': no word on which formats are read or that the files are empty",
    ),
    Defect(
        "REFUSE-DAMAGED", "cli:refusal",
        lambda a, s: a in MANIFEST and _pictures(s) and _damaged(s),
        "a manifest whose every stack is empty or damaged is refused with the first file's reason "
        "('the file is truncated or damaged') and no way out (re-export it, or leave it out)",
    ),
    Defect(
        "REFUSE-PLANE-FILES", "cli:refusal",
        lambda a, s: a == "depth" and _several_planes(s),
        "depth reads each plane file of several stacks in one folder as a stack and refuses "
        "'a single 2D plane, not a z-stack', naming no fix (a folder of its own for each stack's planes)",
    ),
    Defect(
        "REFUSE-ONE-CHANNEL", "cli:refusal",
        lambda a, s: a == "viability" and not _pictures(s) and (s.chan.n < 2 or _several_planes(s)),
        "Live/Dead on a stack with one channel: 'channel 1 requested but the file has 1 channels' "
        "(nobody requested one) names no fix: it needs a live and a dead channel",
    ),
    Defect(
        "NOTE-CHANNEL-ELIMINATION", "cli:noted", _channel_by_elimination,
        "a signal channel found by elimination (the one channel that is no nuclear stain) leaves "
        "no note in run_config.json; only the positional fallback records its guess",
    ),
    Defect(
        "NOTE-CONTAINER-FIRST-ONLY", "cli:noted", _container_first_only,
        "a manifest that lists a multi-series file without `series` reads its first image only; the "
        "reader's 'first of N series' warning is on stderr and in no note of run_config.json",
    ),
    Defect(
        "CONTAINER-FIRST-ONLY", "cli:series", _container_first_only,
        "a manifest (depth, domains, Live/Dead) that lists a multi-series file without `series` "
        "measures one sample for the file, not one for each of its images (quant measures each)",
    ),
    Defect(
        "UNIT-TEXT-DEPTH", "cli:units",
        lambda a, s: a == "depth" and s.fmt not in CALIBRATED_Z and _measures(a, s),
        "depth prints 'AUC windows fitted to the shallowest stack: 0–4 µm, …' on files that give "
        "no z-step, while its tables below say px",
    ),
    Defect(
        "UNIT-TEXT-DOMAINS", "cli:units",
        lambda a, s: a == "domains" and s.fmt not in CALIBRATED_XY and _measures(a, s),
        "domains prints 'Structure sizes fitted to the stacks' field and pixel: smallest structure "
        "N µm' on files that give no pixel size, where the lengths are pixels",
    ),
    Defect(
        "BLANK-MEASURED-UNSAID", "cli:blank",
        lambda a, s: a in QUANT and _has_blank(s) and _measures(a, s),
        "quant2d and quant3d measure a file named like a blank ('unstained 1', '空白 1') as a "
        "sample and say nothing, though they say it of label images; only --leave-out sets it aside",
    ),
    Defect(
        "BLANK-WORDS-MISSING", "cli:blank",
        lambda a, s: a in MANIFEST and _lacks_the_words(s) and _measures(a, s),
        "the fill does not read 'ohne Farbstoff', 'sans colorant' or 'sin tinción' as blanks "
        "(blank_words.json has no 'ohne', 'sans', 'sin'), so the stack is measured as a sample and "
        "the run never warns that it holds no signal",
    ),
    Defect(
        "FLAT-GROUPING-ALL-OR-NOTHING", "cli:conditions",
        lambda a, s: s.layout == "flat" and _has_blank(s) and _measures(a, s)
        and (a in QUANT or _lacks_the_words(s)),
        "one file name that is no replicate of another (a blank among a flat folder's files) "
        "makes sample_names.split_by_name give up on every file: quant makes each file a condition "
        "of its own and the fill puts them all in one",
    ),
    Defect(
        "BLANK-WORDS-MISSING", "gui:blanks",
        lambda a, s: _lacks_the_words(s) and not _several_planes(s),
        "blank_words.json lacks the words for no dye in German (ohne), French (sans) and Spanish "
        "(sin): a stack so named is neither taken for a blank nor asked about",
    ),
    Defect(
        "PLANE-FILES-AS-SAMPLES", "cli:plane_files", lambda a, s: a == "domains" and _several_planes(s),
        "domains measures each plane file of several stacks in one folder as a stack of one plane "
        "(112 samples for 7 stacks), neither reading the stacks nor refusing",
    ),
    Defect(
        "FILL-PLANE-FILES-AS-STACKS", "gui:counts", lambda a, s: _several_planes(s),
        "the listing offers every plane file as a stack when a folder holds the planes of several "
        "stacks (114 stacks for 9), so the fill counts and groups them wrongly",
    ),
    Defect(
        "FILL-CONTAINER-UNCOUNTED", "gui:images", lambda a, s: s.fmt == "ome_multi",
        "the header check gives no count of a container's images, so the fill shows a "
        "multi-series file as one sample before the run and the run measures several",
    ),
)  # fmt: skip


def marks(invariant: str, analysis: str, spec: Spec | str) -> list[pytest.MarkDecorator]:
    """The strict xfail mark of the defects ``invariant`` has on this case, none when it has none
    (``spec`` is the case's spec, or its kind for a case that has none)."""
    hit = [d for d in DEFECTS if d.invariant == invariant and d.where(analysis, spec)]  # type: ignore[arg-type]
    if not hit:
        return []
    reason = "; ".join(f"{d.id}: {d.reason}" for d in hit)
    return [pytest.mark.xfail(strict=True, reason=reason, raises=AssertionError)]
