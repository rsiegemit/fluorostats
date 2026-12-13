"""Live/Dead viability quantification from two-channel fluorescence.

The classic Calcein-AM (live) / ethidium-or-PI (dead) assay reports two
signals. In thick 3D samples, confocal intensity attenuates with depth, so a
single plane or a maximum-intensity projection *overestimates* viability and
misses depth-dependent core death. This module quantifies viability in a
depth-aware way:

    - ``live_dead_fractions``     — whole-volume live / dead area or volume
                                    fractions and a viability ratio.
    - ``viability_depth_profile`` — per-z live / dead fraction (reveals a
                                    depth gradient a 2D method cannot see).
    - ``viability_2d_vs_3d``      — mid-plane vs MIP vs full-3D live fraction,
                                    quantifying the 2D overestimation.
    - ``attenuation_correct``     — per-z intensity normalisation to separate a
                                    biological death gradient from optical decay.

Segmentation is delegated to :mod:`fluorostats.segment`; pass already-segmented
boolean masks, or raw channels plus a ``threshold``/``method`` to segment here. The
segmentation keywords are ``method``, ``min_size``, ``threshold_scale`` and
``opening`` (`segment.binarize`'s; its default 3D ``"ball"`` opening erases cells
thinner than 3 z-slices, so use ``opening="disk"`` for a monolayer).
"""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from pathlib import Path
from typing import NamedTuple

import numpy as np

from . import notes
from .objects import count_local_maxima, label_3d, watershed_split
from .segment import binarize

# Thresholding method used to segment a channel when none is given.
DEFAULT_SEG_METHOD = "otsu"
# Smallest object (voxels) kept when segmenting a channel for area/coverage.
AREA_MIN_SIZE = 32
# Smallest object (voxels) kept when counting cells: counting keeps small real cells.
COUNT_MIN_SIZE = 5
# `choose_count_method`'s regime thresholds: SNR at or above CLEAN_SNR is clean, below
# LOW_SNR is noisy; peaks per connected component above CROWDED is crowded. Hand-set
# heuristics (v0.6), checked only on the synthetic regimes in tests/test_viability.py;
# no benchmark table chose them, hence "auto" escalates to maxima only when an image
# is both clearly clean and clearly crowded.
CLEAN_SNR = 8.0
LOW_SNR = 3.0
CROWDED = 1.5
# The regime estimate's peak count: peaks above REGIME_THRESHOLD_REL of the image
# maximum, smoothed with sigma = radius / RADIUS_PER_SIGMA (also the smoothing the
# maxima count gets from the estimated radius). Hand-set with the constants above;
# no benchmark table chose them.
REGIME_THRESHOLD_REL = 0.2
RADIUS_PER_SIGMA = 1.5


def _mask(
    channel: np.ndarray | None,
    mask: np.ndarray | None = None,
    method: str = DEFAULT_SEG_METHOD,
    threshold_scale: float = 1.0,
    min_size: int = AREA_MIN_SIZE,
    opening: str = "ball",
) -> np.ndarray:
    if mask is not None:
        return mask > 0
    if channel is None:
        raise ValueError("nothing to segment: pass the channel or its mask")
    return binarize(
        channel, method=method, threshold_scale=threshold_scale, min_size=min_size, opening=opening
    )


def _count_cc(ch, sig, cseg, min_distance, threshold_rel) -> int:
    return label_3d(_mask(ch, **cseg), min_size=COUNT_MIN_SIZE)[1]


def _count_watershed(ch, sig, cseg, min_distance, threshold_rel) -> int:
    return watershed_split(_mask(ch, **cseg), min_distance=min_distance)[1]


def _count_maxima(ch, sig, cseg, min_distance, threshold_rel) -> int:
    return count_local_maxima(ch, min_distance, threshold_rel, smooth_sigma=sig)["count"]


class _Counter(NamedTuple):
    """A count method: ``count(ch, sigma, seg, min_distance, threshold_rel)`` and
    whether it takes a smoothing sigma estimated from the cell radius (``smoothed``;
    the others are given 0.0)."""

    count: Callable[..., int]
    smoothed: bool


# The object-counting modes of `live_dead_by_count`, in the order ``method="all"``
# reports them (and `viability_batch` writes their columns).
_COUNTERS = {
    "cc": _Counter(_count_cc, smoothed=False),
    "watershed": _Counter(_count_watershed, smoothed=False),
    "maxima": _Counter(_count_maxima, smoothed=True),
}
COUNT_METHODS = tuple(_COUNTERS)
# Each counting mode in words, for the reason a run records with its counts.
COUNT_METHOD_WORDS = {
    "cc": "connected pieces counted",
    "watershed": "touching cells split along their distance ridges, then counted",
    "maxima": "intensity peaks counted",
}


# Well-known Live/Dead dyes, matched in channel names when a run does not give its
# channel indices; the vocabulary is dyes.json, which the interface reads too. Live:
# calcein, FITC/fluorescein, 488 nm dyes, the words "live" and "green". Dead: propidium
# iodide, ethidium homodimer, SYTOX, 7-AAD, DRAQ7, TO-PRO, TRITC-type reds, 561/594/640
# nm lines, "dead" and "red". A laser line or colour (``imaged_as``) is only how the
# microscope names a channel: a match is the likely role, never proof, and a dye's own
# name outranks it ("SYTOX Green" is dead). Reporters (GFP, mCherry) mark cells whatever
# their state, so they are no Live/Dead dye.
_DYES = json.loads(Path(__file__).with_name("dyes.json").read_text(encoding="utf-8"))
_SECTIONS = ("dyes", "filter_sets", "words", "imaged_as")


def _any_of(patterns: list[str]) -> re.Pattern:
    return re.compile("|".join(patterns), re.IGNORECASE)


LIVE_DYES = _any_of([p for s in _SECTIONS for p in _DYES["live"].get(s, [])])
DEAD_DYES = _any_of([p for s in _SECTIONS for p in _DYES["dead"].get(s, [])])
# Each role named as a dye, a filter set or the word itself: not by a laser line or colour.
_NAMED = {
    role: _any_of([p for s in _SECTIONS if s != "imaged_as" for p in _DYES[role].get(s, [])])
    for role in ("live", "dead")
}
# How a microscope names a channel by its laser line or colour, not by its dye.
_IMAGED_AS = _any_of(_DYES["live"]["imaged_as"] + _DYES["dead"]["imaged_as"])
# Channels never taken as live or dead, by name or by position: nuclear stains (DAPI,
# Hoechst, DRAQ5, NucBlue) mark every cell, fixed-cell stains (phalloidin, Ki-67, an
# antibody) need cells already fixed, and transmitted light (brightfield, DIC, phase) is
# no stain ("Phalloidin-488" is no live dye for its 488).
NOT_LIVE_DEAD = _any_of(_DYES["not_live_dead"])


def _names_role(name: str, pattern: re.Pattern, other: re.Pattern) -> bool:
    """Whether ``name`` names the role of ``pattern``: it matches, and the other role's
    match is no stronger (a dye name outranks a laser line or colour: "SYTOX Green")."""
    if not pattern.search(name) or NOT_LIVE_DEAD.search(name):
        return False
    dye = _IMAGED_AS.sub(" ", name)
    return bool(pattern.search(dye)) or not other.search(dye)


def imaged_as_only(
    channel_names: list[str], live: int | None = None, dead: int | None = None
) -> dict[str, str]:
    """The roles `live_dead_channels` takes by a channel's laser line or colour alone
    ("488 nm", "Red", "Phalloidin-561" aside), each with that channel's name: the likely
    role, never proof, so a run reports it as a guess. A given index (``live`` /
    ``dead``) is the user's word; a role no name shows is `channel_note`'s."""
    guessed = {}
    for role, given, dyes, other in (
        ("live", live, LIVE_DYES, DEAD_DYES),
        ("dead", dead, DEAD_DYES, LIVE_DYES),
    ):
        named = [n for n in channel_names if _names_role(n, dyes, other)] if given is None else []
        if named and not _NAMED[role].search(named[0]):
            guessed[role] = named[0]
    return guessed


# What `live_dead_channels` says when only a nuclear stain or transmitted light is left
# for a role (it refuses the stack).
NUCLEAR_LEFT = "is a nuclear stain or transmitted light, not a"


def channel_note(channel_names: list[str], live: int | None = None, dead: int | None = None) -> str:
    """Why a stack's live and dead channels may be wrong, or ``""`` when each is
    either given (``live`` / ``dead``) or found by a dye name (`LIVE_DYES` /
    `DEAD_DYES`). A stack whose names show neither dye (a DAPI and far-red stack
    among Live/Dead stacks) gets its channels by position in `live_dead_channels`,
    so its readouts measure the wrong stains; one whose channel left for a role is a
    nuclear stain or transmitted light is refused there instead, and the note says it
    cannot be measured, as the run will find."""
    missing = [
        role
        for role, given, dyes, other in (
            ("live", live, LIVE_DYES, DEAD_DYES),
            ("dead", dead, DEAD_DYES, LIVE_DYES),
        )
        if given is None and not any(_names_role(n, dyes, other) for n in channel_names)
    ]
    if not missing:
        return ""
    names = ", ".join(channel_names) or "none"
    said = f"no channel name shows a {' or '.join(missing)} dye (channels: {names})"
    try:
        with notes.quiet():  # only whether it is refused: the run warns of a guess itself
            live_dead_channels(channel_names, live, dead)
    except ValueError as e:
        if NUCLEAR_LEFT in str(e):
            role = "live" if "the live channel" in str(e) else "dead"
            return (
                f"{said}, and the channel left for {role} is a nuclear stain or transmitted "
                f"light, so it cannot be measured until its {role} channel is chosen"
            )
    return f"{said}; taken by position, so it may be the wrong stain"


def live_dead_channels(
    channel_names: list[str], live: int | None = None, dead: int | None = None
) -> tuple[int, int]:
    """Indices ``(live, dead)`` of the live and dead channels among ``channel_names``.

    An index given explicitly is used as is. Otherwise the first channel whose name
    names the role (`LIVE_DYES` / `DEAD_DYES`, a dye name outranking a laser line or
    colour) is chosen; with no match the channel is a guess by position (live 0, dead 1),
    announced with a RuntimeWarning: the first channel from there that the other role
    has not taken and that is no nuclear stain, fixed-cell stain or transmitted light
    (`NOT_LIVE_DEAD`). Raises ValueError when only such a channel is left for a role (it
    is asked for instead), if both resolve to one channel, or an index is negative or
    past the channel count.
    """

    def by_name(given, pattern, other):
        if given is not None:
            return given
        found = (i for i, name in enumerate(channel_names) if _names_role(name, pattern, other))
        return next(found, None)

    def guess(role, preferred, taken):
        order = sorted(range(len(channel_names)), key=lambda i: i != preferred)
        free = [i for i in order if i != taken]
        stained = [i for i in free if not NOT_LIVE_DEAD.search(channel_names[i])]
        if free and not stained:
            # only a nuclear stain or transmitted light is left: it marks every cell (or
            # none), so counting it as live or dead is no viability; ask instead
            left = ", ".join(channel_names[i] for i in free)
            raise ValueError(
                f"no channel name identifies the {role} channel among {channel_names}, "
                f"and the channel left by position ({left}) {NUCLEAR_LEFT} {role} dye; "
                f"set {role}_channel to choose it"
            )
        # a one-channel stack has none free: the preferred index, refused below
        default = (stained or [preferred])[0]
        notes.warn(
            f"no channel name identifies the {role} channel among "
            f"{channel_names}; using channel {default} by position. Set "
            f"{role}_channel in the manifest if that is wrong.",
            RuntimeWarning,
            stacklevel=3,
        )
        return default

    li = by_name(live, LIVE_DYES, DEAD_DYES)
    di = by_name(dead, DEAD_DYES, LIVE_DYES)
    if li is None:
        li = guess("live", 0, di)
    if di is None:
        di = guess("dead", 1, li)
    if min(li, di) < 0:
        raise ValueError(f"channel indices must not be negative, got live {li}, dead {di}")
    if li == di:
        raise ValueError(
            f"live and dead are both channel {li} of {channel_names}; set "
            "live_channel and dead_channel explicitly"
        )
    if max(li, di) >= len(channel_names):
        raise ValueError(
            f"channel {max(li, di)} requested but the file has "
            f"{len(channel_names)} channels {channel_names}"
        )
    return li, di


def live_ratio(n_live: float | np.integer, n_dead: float | np.integer) -> float:
    """Viability ``live / (live + dead)``; NaN when there is nothing to count."""
    total = n_live + n_dead
    return float(n_live / total) if total > 0 else float("nan")


def live_dead_fractions(
    live: np.ndarray,
    dead: np.ndarray | None = None,
    *,
    live_mask: np.ndarray | None = None,
    dead_mask: np.ndarray | None = None,
    **seg,
) -> dict:
    """Whole-volume live / dead fractions and viability ratio.

    Returns dict: live_fraction, dead_fraction (of all voxels), and
    viability = live / (live + dead) area (NaN if no cells detected). Without a
    dead channel or mask, dead_fraction and viability are NaN.
    """
    lm = _mask(live, live_mask, **seg)
    lf = float(lm.mean())
    out = {"live_fraction": lf, "dead_fraction": float("nan"), "viability": float("nan")}
    if dead is not None or dead_mask is not None:
        dm = _mask(dead, dead_mask, **seg)
        df = float(dm.mean())
        out["dead_fraction"] = df
        out["viability"] = live_ratio(lm.sum(), dm.sum())
    return out


def _estimate_regime(channel: np.ndarray, **seg) -> dict:
    """Estimate cell size, SNR, and crowding to pick a counting method.

    Crowding = (smoothed peak count) / (connected-component count): when cells
    overlap, CC merges them into few blobs while one peak still marks each cell,
    so the ratio rises. Gated behind SNR so noise (which inflates peaks) does not
    masquerade as crowding.

    The radius is in voxels, from the median object voxel count, so it assumes
    isotropic voxels (on anisotropic stacks it is a voxel-count equivalent).
    """
    seg = {**seg, "min_size": COUNT_MIN_SIZE}  # never let a large min_size hide cells
    mask = _mask(channel, **seg)
    if not mask.any():  # no cells: nothing was measured
        return {"radius": float("nan"), "snr": float("nan"), "crowding": float("nan"), "n_cc": 0}
    ch = np.asarray(channel, float)
    fg, bg = ch[mask], ch[~mask]
    snr = float((fg.mean() - bg.mean()) / (bg.std() + 1e-9))
    labels, n_cc = label_3d(mask, min_size=COUNT_MIN_SIZE)
    sizes = np.bincount(labels.ravel())[1:]
    med = float(np.median(sizes)) if sizes.size else 0.0
    radius = (med / np.pi) ** 0.5 if ch.ndim == 2 else (med * 0.75 / np.pi) ** (1 / 3)
    n_pk = count_local_maxima(
        ch,
        min_distance=max(2, int(radius / RADIUS_PER_SIGMA)),
        threshold_rel=REGIME_THRESHOLD_REL,
        smooth_sigma=max(1.0, radius / RADIUS_PER_SIGMA),
    )["count"]
    crowding = n_pk / max(n_cc, 1)
    return {"radius": radius, "snr": snr, "crowding": float(crowding), "n_cc": n_cc}


def choose_count_method(channel: np.ndarray, **seg) -> dict:
    """Pick a counting method for an intensity channel from its image regime.

    Transparent heuristic (returns its reasoning; always overridable):

    - low SNR (< `LOW_SNR`): ``"cc"`` — connected-component counting is the most
      noise-robust; peak finding would count noise.
    - crowded touching cells (crowding = peaks / connected components > `CROWDED`)
      with a clean image (SNR >= `CLEAN_SNR`): ``"maxima"`` (with auto
      ``smooth_sigma`` ≈ radius/1.5) — peaks separate overlapping cells that CC merges.
    - otherwise (well-separated): ``"cc"`` — exact and robust.

    NOTE: ``"maxima"`` counts local intensity maxima above a fraction of the image
    maximum (`objects.count_local_maxima`, skimage ``peak_local_max``). With its
    defaults it agrees with the ground truth of the synthetic Live/Dead set
    published with the Kerkhoff Fiji macro (CCC 0.987,
    benchmarks/results/b_viability_external_agreement.csv). ``auto`` only escalates
    to it in the clean + crowded regime above, so to reproduce those counts pass
    ``method="maxima"`` explicitly to ``live_dead_by_count``.

    Returns dict: method, smooth_sigma, and the estimated regime metrics (radius,
    snr, crowding: NaN when no cell is segmented; n_cc). The radius and
    smooth_sigma are in voxels (isotropic voxels assumed).
    """
    r = _estimate_regime(channel, **seg)
    # Conservative: default to the noise-robust method (CC), escalate to maxima
    # ONLY when the image is clearly clean AND clearly crowded. Crowding and noise
    # both inflate peak counts and are not cleanly separable from image statistics,
    # so we bias toward the safe method and avoid firing maxima on noisy data.
    if r["n_cc"] == 0:
        method, reason = "cc", "no cells detected"
    elif r["snr"] >= CLEAN_SNR and r["crowding"] > CROWDED:
        method, reason = (
            "maxima",
            (f"clean (SNR {r['snr']:.1f}) and crowded (peaks/CC {r['crowding']:.2f})"),
        )
    elif r["snr"] < LOW_SNR:
        method, reason = "cc", f"low SNR ({r['snr']:.1f}) — CC is noise-robust"
    else:
        method, reason = (
            "cc",
            (f"defaulting to robust CC (SNR {r['snr']:.1f}, crowding {r['crowding']:.2f})"),
        )
    smooth = r["radius"] / RADIUS_PER_SIGMA if _COUNTERS[method].smoothed else 0.0
    return {"method": method, "smooth_sigma": smooth, "reason": reason, **r}


def _count_record() -> dict:
    """The flat `live_dead_by_count` result with nothing computed yet (NaN, or "" for text)."""
    nan = float("nan")
    out: dict = {
        "n_live": nan,
        "n_dead": nan,
        "viability": nan,
        "consensus": nan,
        "spread": nan,
        "method_live": "",
        "method_dead": "",
        "reason_live": "",
        "reason_dead": "",
    }
    for m in COUNT_METHODS:
        out.update({f"n_live_{m}": nan, f"n_dead_{m}": nan, f"viability_{m}": nan})
    return out


def _count_every_method(live: np.ndarray, dead: np.ndarray, count_one, rseg: dict) -> dict:
    """``method="all"`` of `live_dead_by_count`: every count method on both channels,
    their median consensus and spread."""
    out = _count_record()
    # auto-smooth the smoothed methods from each channel's estimated radius
    # (no cells -> radius NaN -> no smoothing)
    sig_l = float(np.nan_to_num(choose_count_method(live, **rseg)["radius"])) / RADIUS_PER_SIGMA
    sig_d = float(np.nan_to_num(choose_count_method(dead, **rseg)["radius"])) / RADIUS_PER_SIGMA
    for m in COUNT_METHODS:
        smoothed = _COUNTERS[m].smoothed
        nl = count_one(live, m, sig_l if smoothed else 0.0)
        nd = count_one(dead, m, sig_d if smoothed else 0.0)
        out.update({f"n_live_{m}": nl, f"n_dead_{m}": nd, f"viability_{m}": live_ratio(nl, nd)})
    vals = [
        out[f"viability_{m}"]
        for m in COUNT_METHODS
        if out[f"viability_{m}"] == out[f"viability_{m}"]
    ]
    if vals:
        out["consensus"] = out["viability"] = float(np.median(vals))
    if len(vals) > 1:  # one viability has no spread
        out["spread"] = float(max(vals) - min(vals))
    every = "every counting method run; the viability is their median"
    out["reason_live"] = out["reason_dead"] = every
    return out


def live_dead_by_count(
    live: np.ndarray,
    dead: np.ndarray,
    *,
    method: str = "auto",
    min_distance: int = 3,
    threshold_rel: float = 0.15,
    smooth_sigma: float = 0.0,
    threshold: str = DEFAULT_SEG_METHOD,
    **seg,
) -> dict:
    """Viability from per-object COUNTS rather than area — robust to crowding.

    ``live_dead_fractions`` reports area-based viability, which under-reports in
    dense fields where cells overlap (merged blobs). Counting objects tracks the
    true live/(live+dead) cell ratio even when cells touch. Counting modes:

    - ``method="auto"`` (default) — picks per-channel via :func:`choose_count_method`
      (transparent regime heuristic); the chosen method + reasoning are returned.
    - ``method="maxima"`` — intensity peak counting (`objects.count_local_maxima`,
      a height floor at a fraction of the image maximum, not a prominence); best for
      crowded single-peak cells. Over-counts flat/noisy cells unless ``smooth_sigma``;
      a channel with nothing segmented counts 0 (its peaks would be noise).
    - ``method="watershed"`` — distance-transform watershed split of the mask.
    - ``method="cc"`` — connected components; exact for separated cells, noise-robust.
    - ``method="all"`` — run every mode (they are cheap) and return each viability
      plus a ``consensus`` (median) and ``spread`` (max−min). Large spread flags a
      hard regime where the counting choice matters. NOTE: without ground truth you
      cannot know which single method is "best" for a given image, so ``all`` reports
      a consensus and a disagreement flag rather than silently picking one.

    ``min_distance`` and ``smooth_sigma`` are in voxels (pixels in 2D) on every
    axis, so they assume isotropic voxels.

    ``threshold`` is the `segment.binarize` method the counts segment with (``method``
    is the counting mode); other ``seg`` keys (``min_size``, ``threshold_scale``)
    pass through to it.

    No single mode is universally best. Every mode returns the same flat keys
    (what a mode does not compute is NaN, or "" for text):

    - ``n_live``, ``n_dead``, ``viability`` — the counts and their ratio (NaN
      counts for ``all``: there is no single count; its viability is the consensus);
    - ``consensus`` — median viability over the methods run (equals ``viability``);
      ``spread`` — max − min of those viabilities, NaN when fewer than two methods
      gave one (a single method ran, or ``all`` found cells with only one);
    - ``method_live``, ``method_dead``, ``reason_live``, ``reason_dead`` — the
      method used on each channel and why (the regime for ``auto``, the mode asked for,
      or every method for ``all``);
    - ``n_live_<m>``, ``n_dead_<m>``, ``viability_<m>`` for every ``m`` in
      `COUNT_METHODS` — the per-method counts that were computed.
    """
    methods = ("auto", "all", *COUNT_METHODS)
    if method not in methods:
        raise ValueError(f"unknown method {method!r}; use one of {methods}")
    cseg = {"min_size": COUNT_MIN_SIZE, **seg, "method": threshold}
    rseg = {**seg, "method": threshold}  # regime estimate, same segmentation

    def _count_one(ch, m, sig):
        # a channel where counting segments nothing (no blob to count) holds no cell: its peaks are noise
        if m == "maxima" and not _mask(ch, **cseg).any():
            return 0
        return _COUNTERS[m].count(ch, sig, cseg, min_distance, threshold_rel)

    if method == "all":
        return _count_every_method(live, dead, _count_one, rseg)

    out = _count_record()

    def _count(ch):
        if method == "auto":
            info = choose_count_method(ch, **rseg)
            m, sig, reason = info["method"], info["smooth_sigma"], info["reason"]
        else:
            m, sig, reason = method, smooth_sigma, f"{COUNT_METHOD_WORDS[method]}, as the run asked"
        return _count_one(ch, m, sig), m, reason

    n_live, ml, rl = _count(live)
    n_dead, md, rd = _count(dead)
    v = live_ratio(n_live, n_dead)
    out.update(
        {
            "n_live": n_live,
            "n_dead": n_dead,
            "viability": v,
            "consensus": v,
            "method_live": ml,
            "method_dead": md,
            "reason_live": rl,
            "reason_dead": rd,
            f"n_live_{ml}": n_live,
            f"n_dead_{md}": n_dead,
        }
    )
    if ml == md:
        out[f"viability_{ml}"] = v
    return out


def viability_depth_profile(
    live: np.ndarray,
    dead: np.ndarray | None = None,
    z_axis: int = 0,
    *,
    live_mask: np.ndarray | None = None,
    dead_mask: np.ndarray | None = None,
    **seg,
) -> dict:
    """Per-z live (and dead) area fraction — the depth-resolved viability.

    Returns dict of 1D arrays (length = n z slices): live_by_z, dead_by_z and
    viability_by_z (the last two all NaN without a dead channel or mask).
    """
    lm = _mask(live, live_mask, **seg)
    axes = tuple(a for a in range(lm.ndim) if a != z_axis)
    live_by_z = lm.mean(axis=axes)
    no_dead = np.full(live_by_z.shape, np.nan)
    out = {"live_by_z": live_by_z, "dead_by_z": no_dead, "viability_by_z": no_dead.copy()}
    if dead is not None or dead_mask is not None:
        dm = _mask(dead, dead_mask, **seg)
        dead_by_z = dm.mean(axis=axes)
        la = lm.sum(axis=axes).astype(float)
        da = dm.sum(axis=axes).astype(float)
        denom = la + da
        out["dead_by_z"] = dead_by_z
        out["viability_by_z"] = np.divide(la, denom, out=np.full_like(la, np.nan), where=denom > 0)
    return out


def viability_2d_vs_3d(
    live: np.ndarray,
    z_axis: int = 0,
    *,
    live_mask: np.ndarray | None = None,
    **seg,
) -> dict:
    """Compare live fraction from a single mid plane, a MIP, and the full 3D
    volume — quantifying how much a 2D readout overestimates viability.

    Returns dict: live_fraction_midplane, live_fraction_mip, live_fraction_3d,
    overestimate_mip = mip / 3d (>1 means the 2D MIP overstates coverage), and
    overestimate_midplane = midplane / 3d.

    The 3D mask uses `segment.binarize`'s ``opening`` (``seg``): the default
    ``"ball"`` erases cells thinner than 3 z-slices, so a monolayer reads a live
    fraction of 0 (overestimate NaN; with a RuntimeWarning when ``"disk"`` would
    keep cells) or one biased to its thickest cells; pass ``opening="disk"`` for
    thin samples.

    Projection: the MIP here is the maximum projection of the 3D live MASK (the
    volume is segmented once in 3D, then projected), so a voxel counts as covered
    if any slice above it is foreground. Segmenting the intensity MIP instead
    (``live_dead_fractions(live.max(z_axis))``, as `viability_batch`'s
    ``live_cov_frac`` does) thresholds the projected intensities and generally
    gives a different fraction.
    """
    lm = _mask(live, live_mask, **seg)
    if not lm.any() and live_mask is None and seg.get("opening", "ball") == "ball":
        if _mask(live, **{**seg, "opening": "disk"}).any():
            notes.warn(
                "viability_2d_vs_3d: the 'ball' opening erased every live cell from the "
                '3D mask (cells thinner than 3 z-slices); pass opening="disk" for a '
                "monolayer. The 3D fractions are 0 and the overestimates NaN.",
                RuntimeWarning,
                stacklevel=2,
            )
    nz = lm.shape[z_axis]
    mid = np.take(lm, nz // 2, axis=z_axis)
    mip = lm.max(axis=z_axis)
    f3d = float(lm.mean())
    f_mid = float(mid.mean())
    f_mip = float(mip.mean())
    return {
        "live_fraction_midplane": f_mid,
        "live_fraction_mip": f_mip,
        "live_fraction_3d": f3d,
        "overestimate_mip": float(f_mip / f3d) if f3d > 0 else float("nan"),
        "overestimate_midplane": float(f_mid / f3d) if f3d > 0 else float("nan"),
    }


def shortcut_fractions(
    live: np.ndarray, z_axis: int = 0, *, live_mask: np.ndarray | None = None, **seg
) -> dict:
    """The live fraction a single-slice 2D shortcut reads from a stack: the 3D live
    mask's middle slice (``live_fraction_midplane``, as `viability_2d_vs_3d`) and
    its slice where the live channel is brightest overall
    (``live_fraction_brightest``, the plane one would focus on). Compare them with
    `viability_2d_vs_3d`'s MIP and 3D fractions. The mask is ``live_mask``, else
    ``live`` segmented with ``seg``."""
    lm = _mask(live, live_mask, **seg)
    nz = lm.shape[z_axis]
    sums = np.asarray(live, float).sum(axis=tuple(a for a in range(live.ndim) if a != z_axis))
    return {
        "live_fraction_midplane": float(np.take(lm, nz // 2, axis=z_axis).mean()),
        "live_fraction_brightest": float(np.take(lm, int(np.argmax(sums)), axis=z_axis).mean()),
    }


def _viability(n_live: float, n_dead: float) -> float:
    total = n_live + n_dead
    return float(n_live / total) if total > 0 else float("nan")


def shortcut_viability(
    live: np.ndarray,
    dead: np.ndarray | None = None,
    z_axis: int = 0,
    *,
    live_mask: np.ndarray | None = None,
    dead_mask: np.ndarray | None = None,
    **seg,
) -> dict:
    """Viability, live / (live + dead), as the full 3D masks and each 2D reduction of
    them read it: the voxelwise 3D value (``viability_3d``), the masks' maximum
    projections (``viability_mip``), their middle slice (``viability_midplane``),
    the slice where the live channel is brightest overall (``viability_brightest``,
    as `shortcut_fractions`) and the mean of every slice's own viability
    (``viability_mean_slices``, over the slices with a live or dead pixel). NaN where
    nothing is live or dead. The masks are ``live_mask`` / ``dead_mask``, else
    ``live`` / ``dead`` segmented with ``seg``; ValueError without ``dead`` or
    ``dead_mask``."""
    if dead is None and dead_mask is None:
        raise ValueError("shortcut_viability needs the dead channel or dead_mask")
    lm = _mask(live, live_mask, **seg)
    dm = _mask(dead, dead_mask, **seg)
    nz = lm.shape[z_axis]
    sums = np.asarray(live, float).sum(axis=tuple(a for a in range(live.ndim) if a != z_axis))

    def plane(i: int) -> float:
        return _viability(np.take(lm, i, axis=z_axis).sum(), np.take(dm, i, axis=z_axis).sum())

    per_slice = [plane(i) for i in range(nz)]
    counted = [v for v in per_slice if v == v]
    return {
        "viability_3d": _viability(float(lm.sum()), float(dm.sum())),
        "viability_mip": _viability(
            float(lm.max(axis=z_axis).sum()), float(dm.max(axis=z_axis).sum())
        ),
        "viability_midplane": per_slice[nz // 2],
        "viability_brightest": per_slice[int(np.argmax(sums))],
        "viability_mean_slices": float(np.mean(counted)) if counted else float("nan"),
    }


# The reference slices `attenuation_correct` can scale every slice to.
ATTENUATION_REFERENCES = ("max", "first", "mean")


def attenuation_correct(
    volume: np.ndarray,
    z_axis: int = 0,
    *,
    reference: str = "max",
) -> np.ndarray:
    """Per-z intensity normalisation to compensate depth attenuation.

    Each z slice is scaled so its mean matches a reference slice (the brightest
    slice by default, i.e. shallow, least-attenuated). Signal that then *stays*
    low with depth reflects genuine biology, not optical decay — use before
    :func:`viability_depth_profile` to check a death gradient is real.

    ``reference`` is ``"max"``, ``"first"`` (the first slice) or ``"mean"`` (the
    mean of the slice means). Returns a new float array; the input is not modified.
    """
    if reference not in ATTENUATION_REFERENCES:
        raise ValueError(f"reference must be one of {ATTENUATION_REFERENCES}, got {reference!r}")
    vol = volume.astype(np.float32)
    axes = tuple(a for a in range(vol.ndim) if a != z_axis)
    slice_means: np.ndarray = vol.mean(axis=axes)
    if reference == "max":
        ref = slice_means.max()
    elif reference == "first":
        ref = slice_means.flat[0]
    else:  # "mean"
        ref = slice_means.mean()
    scale = np.divide(ref, slice_means, out=np.ones_like(slice_means), where=slice_means > 0)
    shape = [1] * vol.ndim
    shape[z_axis] = -1
    return vol * scale.reshape(shape)


__all__ = [
    "ATTENUATION_REFERENCES",
    "live_dead_channels",
    "channel_note",
    "live_ratio",
    "live_dead_fractions",
    "live_dead_by_count",
    "choose_count_method",
    "viability_depth_profile",
    "viability_2d_vs_3d",
    "shortcut_viability",
    "attenuation_correct",
]
