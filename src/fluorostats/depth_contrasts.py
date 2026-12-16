"""Group statistics of a depth-penetration run (`depth_batch`), shared by every driver.

With two or more groups, `contrasts` computes the two-sided Mann–Whitney contrasts of
every pair of groups (primary stacks' normalised AUC per window, BH-corrected across
the windows, and the accepted λ fits); the console summary prints them and
`write_contrasts_csv` writes them to ``contrasts.csv``. Two groups are one pair; with
more, every pair (in manifest order) has its rows and the BH family is the whole
window × pair grid (λ: the pairs). A Welch t-test is printed only when the manifest
asks for parametric tests (EXP-2).
"""

from __future__ import annotations

import csv
from collections.abc import Callable, Mapping, Sequence
from itertools import combinations
from pathlib import Path

import numpy as np

from . import depth, stats, stats_omnibus
from .depth import window_label, window_title
from .depth_fit import r2_text
from .depth_tables import retention_column
from .manifest import ROLE_PRIMARY

# The contrasted metrics (contrasts.csv ``metric``): the normalised AUC, one row per
# window (``auc_per_stack.csv`` ``auc_normalized_<window>``), and the accepted λ fits.
AUC_METRIC = "auc_normalized"
LAMBDA_METRIC = "lambda_um"
CONTRAST_METRICS = (AUC_METRIC, LAMBDA_METRIC)
# Why a window is not tested when it ends inside the surface slices every profile is
# normalised to: it has no normalised AUC for any stack (`depth_batch._window_aucs`), which
# is no "n<2" (r37 synthetic F2).
INSIDE_REFERENCE = "the window ends inside the first {} slices every profile is normalised to"
# Why a full-depth window is not tested: its stacks differ in depth, so a deeper one sums
# more and the values do not compare. Two stacks are one depth when they differ by at
# most one z-step (the larger of theirs) or `SAME_DEPTH` of the deeper (`same_depth`), as
# the interface's board says (`findings.ts` mixedDepthNote; shared cases in
# ``tests/same_depth_cases.json``).
DEPTHS_DIFFER = "depths differ"
SAME_DEPTH = 0.01
# float rounding: 480 − 475.2 is 4.800000000000011, one 4.8 µm step and 1.0000000000000022 %
_ROUNDING = 1e-9


def same_depth(a: tuple[float, float], b: tuple[float, float]) -> bool:
    """Whether two stacks, each ``(depth, z_step)`` (a z-step NaN when unknown), reach
    one depth: they differ by at most one z-step (the larger of the two) or by at most
    `SAME_DEPTH` of the deeper, up to float rounding."""
    steps = [s for s in (a[1], b[1]) if s == s]
    allowed = max([SAME_DEPTH * max(a[0], b[0]), *steps])
    return abs(a[0] - b[0]) <= allowed * (1 + _ROUNDING)


def depths_alike(stacks: Sequence[tuple[float, float]]) -> bool:
    """Whether every pair of ``stacks`` (each ``(depth, z_step)``) is one depth (`same_depth`)."""
    return all(same_depth(a, b) for a, b in combinations(stacks, 2))


def _depths_differ(rows, groups: Sequence[str] | None = None) -> bool:
    """Whether the primary stacks with a full-depth AUC (of ``groups``, else all) are
    not all one depth (`depths_alike`)."""
    lab = window_label(depth.FULL)
    stacks = [
        (r["result"]["auc"][lab]["covered_um"], r["result"].get("voxel_z_um", np.nan))
        for r in rows
        if r["role"] == ROLE_PRIMARY
        and (groups is None or r["group"] in groups)
        and r["result"]["auc"][lab]["normalized"] == r["result"]["auc"][lab]["normalized"]
    ]
    return not depths_alike(stacks)


def _auc_by_group(rows, w) -> dict[str, list[float]]:
    """Primary stacks' normalised AUC over window ``w``, by group (in manifest order)."""
    lab = window_label(w)
    by_group: dict[str, list[float]] = {}
    for r in rows:
        if r["role"] == ROLE_PRIMARY:
            by_group.setdefault(r["group"], []).append(r["result"]["auc"][lab]["normalized"])
    return by_group


def _n_partial(rows, w, groups: tuple[str, str]) -> int:
    """Primary stacks of the tested ``groups`` with an AUC over window ``w`` that
    covers only part of it; for the full-depth window, which each stack takes over its
    own depth, those that do not reach the deepest tested one's depth (`same_depth`: a
    stack within one z-step or 1 % of it reaches it, r13 corr r12-L1)."""
    lab = window_label(w)
    prim = [r for r in rows if r["role"] == ROLE_PRIMARY and r["group"] in groups]
    valued = [r for r in prim if r["result"]["auc"][lab]["normalized"] == r["result"]["auc"][lab]["normalized"]]  # fmt: skip
    if w == depth.FULL:
        stacks = [
            (r["result"]["auc"][lab]["covered_um"], r["result"].get("voxel_z_um", np.nan))
            for r in valued
        ]
        deepest = max(stacks, key=lambda s: s[0], default=None)
        return sum(not same_depth(s, deepest) for s in stacks) if deepest else 0
    aucs = [r["result"]["auc"][lab] for r in valued]
    return sum(a["covered_um"] < a["width_um"] for a in aucs)


def _lambda_by_group(rows) -> dict[str, list[float]]:
    """Accepted (``fit_ok``) λ of primary stacks, by group (in manifest order); a group
    with primary stacks but no accepted fit is there, empty, so its pairs are listed as
    not tested rather than left out."""
    by_group: dict[str, list[float]] = {}
    for r in rows:
        if r["role"] == ROLE_PRIMARY:
            values = by_group.setdefault(r["group"], [])
            if r["result"]["fit"].fit_ok:
                values.append(r["result"]["fit"].lambda_um)
    return by_group


def _mann_whitney_row(metric: str, window: str, by_group: Mapping[str, Sequence[float]]) -> dict:
    """Two-sided Mann–Whitney between the two groups of ``by_group``, as a contrasts row."""
    (ga, va), (gb, vb) = by_group.items()
    mw = stats.mann_whitney(va, vb)
    return {
        "metric": metric,
        "window": window,
        "group_a": ga,
        "group_b": gb,
        "n_a": mw["n_x"],
        "n_b": mw["n_y"],
        "U": mw["u"],
        "p": mw["p"],
        "cliffs_delta": mw["cliffs_delta"],
        "test": stats.MANN_WHITNEY_TEST,
        "reason": mw["reason"],
        "n_partial": 0,
    }


def across_pairs(noun: str, n_groups: int) -> str:
    """The BH family a ``correction`` names: ``noun`` (e.g. ``"metrics"``) with two
    groups, the grid ``"metric x group-pair tests"`` with more."""
    return noun if n_groups <= 2 else f"{noun.removesuffix('s')} x group-pair tests"


def family_correction(n_tested: int, across: str) -> str:
    """The ``correction`` of a BH family of ``n_tested`` tests with a p-value: "across n
    <across>" for two or more; a single test is not corrected (its q is its p) and a family
    with no p-value corrects nothing, so neither names a count of 0 or 1 "pairs"."""
    if n_tested == 0:
        return "none (no test had a p-value)"
    if n_tested == 1:
        return "none (single test; q = p)"
    return f"{stats.BENJAMINI_HOCHBERG} FDR across {n_tested} {across}"


def mann_whitney_contrasts(
    entries: Sequence[tuple[str, str, Mapping[str, Sequence[float]]]],
    across: str | None = None,
    refuse: Callable[[dict], str] | None = None,
    twin_of: Mapping[str, str] | None = None,
) -> list[dict]:
    """Contrast rows for any driver: one per ``(metric, window, by_group)`` entry and
    pair of its groups (``by_group``: group name -> values; pairs in its order, so
    two groups give one row and one group none).

    With ``across`` (a noun such as ``"windows"``) the entries are one family and
    their p-values are BH-corrected together ("Benjamini–Hochberg FDR across n
    <across>", n counting the entries with a p-value); without it each row is its own test (q = p). ``window`` is free text
    (empty when it does not apply). ``reason`` is `stats.mann_whitney`'s: empty when
    tested, else why p is NaN (e.g. "n<2": a group below `stats.MIN_N`, left out of
    the BH family). ``n_partial`` (values measured over only part of their window)
    is 0 here; `contrasts` sets it for depth AUC rows. A row ``refuse`` gives a reason
    for is listed not tested, for that reason, and left out of the family. An entry
    whose measure (its window, else its metric) is in ``twin_of`` (`stats.twins`: the
    very values of an earlier one in every sample) names that one in ``same_as`` and,
    when it could be tested, is not: the same test, listed for
    `stats.SAME_VALUES_REASON` and left out of the family. Rows have the
    `write_contrasts_csv` columns.
    """
    rows: list[dict] = []
    for metric, window, bg in entries:
        same_as = (twin_of or {}).get(window or metric, "")
        for a, b in combinations(bg, 2):
            row = _mann_whitney_row(metric, window, {a: bg[a], b: bg[b]})
            why = refuse(row) if refuse is not None else ""
            if not why and not row["reason"] and same_as:
                why = stats.SAME_VALUES_REASON.format(same_as)
            if why:
                row = {**row, "U": np.nan, "p": np.nan, "cliffs_delta": np.nan, "reason": why}
            rows.append({**row, "same_as": same_as})
    if across is None:
        return [{**c, "q": c["p"], "correction": "none (single test; q = p)"} for c in rows]
    qs = [float(q) for q in stats.bh_fdr([c["p"] for c in rows])]
    n_tested = sum(c["p"] == c["p"] for c in rows)  # bh_fdr leaves NaN p out
    correction = family_correction(n_tested, across)
    return [{**c, "q": q, "correction": correction} for c, q in zip(rows, qs)]


def by_group(rows: list[dict], groups: list[str], metric: str) -> dict[str, list[float]]:
    """``metric``'s non-NaN values of ``rows`` per group, in ``groups`` order."""
    return {
        g: [r[metric] for r in rows if r["group"] == g and r[metric] == r[metric]] for g in groups
    }


def metric_contrasts(
    rows: list[dict], groups: list[str], metrics: Sequence[str], secondary: Sequence[str] = ()
) -> list[dict]:
    """Per-stack ``metrics`` contrasted between every pair of ``groups`` (in order):
    two-sided Mann–Whitney (`mann_whitney_contrasts`; ``window`` empty) on each
    metric's non-NaN values, a pair with an empty group skipped, BH-FDR across the
    whole metric × pair grid (two groups: across the metrics). None with fewer than
    two groups. The domains and viability drivers' contrasts. The analysis's secondary
    measures (``secondary``, those not in ``metrics``; built in, never switched on by the
    run) follow in a family of their own, corrected among themselves, each row naming
    its ``family``. A measure with the very values of one before it in every sample of
    ``groups`` (`stats.twins`, the main measures first) is listed not tested."""
    extra = [m for m in dict.fromkeys(secondary) if m not in metrics]
    sampled = [r for r in rows if r["group"] in groups]
    twin_of = stats.twins({m: [r[m] for r in sampled] for m in [*metrics, *extra]})
    main = _metric_family(rows, groups, metrics, "metrics", twin_of)
    if not extra or not main:
        return main
    more = _metric_family(rows, groups, extra, "secondary measures", twin_of)
    return stats.tag_families(main, more)


def _metric_family(
    rows: list[dict],
    groups: list[str],
    metrics: Sequence[str],
    noun: str,
    twin_of: Mapping[str, str],
) -> list[dict]:
    """`metric_contrasts` of one family, its correction naming its measures ``noun``."""
    entries = []
    for mk in metrics:
        bg = by_group(rows, groups, mk)
        entries += [(mk, "", {a: bg[a], b: bg[b]}) for a, b in combinations(groups, 2)]
    tested = [e for e in entries if all(e[2].values())]
    return mann_whitney_contrasts(tested, across_pairs(noun, len(groups)), twin_of=twin_of)


def contrasts(rows: list[dict], windows: list[tuple]) -> list[dict]:
    """The group statistics of a depth run: every pair of groups (none with fewer than two).

    One row per AUC window and pair on the primary stacks' normalised AUC, BH-corrected
    across the windows (more than two groups: across the window × pair grid; a
    full-depth pair whose stacks differ in depth not tested, `DEPTHS_DIFFER`), and one
    per pair on accepted λ fits (two groups with a fit: a single test, q = p; more:
    BH across the pairs). Columns: metric,
    window, group_a, group_b, n_a, n_b, U, p, q, cliffs_delta, test, correction, reason,
    n_partial. ``n_partial`` counts the tested stacks whose depth covers the window
    only partly (their AUC is over the covered part: see ``window_covered_um`` in
    ``auc_per_stack.csv``); 0 for λ. A window whose stacks hold the very values of a
    window before it (`stats.twins`) is listed not tested, naming it. The console
    summary prints these same rows; `write_contrasts_csv` writes them.
    """
    auc = [(AUC_METRIC, window_label(w), _auc_by_group(rows, w)) for w in windows]
    n_groups = max((len(bg) for _, _, bg in auc), default=0)
    by_label = {window_label(w): w for w in windows}
    # each window's values, stack by stack (`_auc_by_group` keeps every primary stack)
    twin_of = stats.twins({w: [v for g in bg.values() for v in g] for _, w, bg in auc})
    inside, full = _reference_refusal(rows), _full_refusal(rows)
    auc_rows = [
        {**c, "n_partial": _n_partial(rows, by_label[c["window"]], (c["group_a"], c["group_b"]))}
        for c in mann_whitney_contrasts(
            auc, across_pairs("windows", n_groups), lambda c: inside(c) or full(c), twin_of
        )
    ]
    main = auc_rows + _lambda_contrasts(rows)
    switched_on = _retention_contrasts(rows, n_groups)
    if not switched_on:
        return main
    return stats.tag_families(main, switched_on)


def _retention_depths(rows) -> list[float]:
    """The depths a run measured the retention at (opt-in), in order."""
    found = {d for r in rows if r["role"] == ROLE_PRIMARY for d in r["result"].get("retention", {})}
    return sorted(found)


def _retention_contrasts(rows, n_groups: int) -> list[dict]:
    """The switched-on family of `contrasts`: the retention at each depth the run asked
    for (`depth_tables.retention_column`), every pair, BH-corrected among these alone
    (the main family's q unchanged): `contrasts`' secondary family."""
    entries = []
    for d in _retention_depths(rows):
        values: dict[str, list[float]] = {}
        for r in rows:
            if r["role"] == ROLE_PRIMARY:
                v = r["result"]["retention"].get(d, np.nan)
                values.setdefault(r["group"], [])
                if v == v:
                    values[r["group"]].append(v)
        entries.append((retention_column(d), "", values))
    across = across_pairs("switched-on measures", n_groups)
    return mann_whitney_contrasts(entries, across=across)


def _full_refusal(rows) -> Callable[[dict], str]:
    """`mann_whitney_contrasts`' ``refuse`` of a depth run: a full-depth pair whose
    stacks differ in depth (`DEPTHS_DIFFER`)."""
    full = window_label(depth.FULL)

    def refuse(c: dict) -> str:
        pair = (c["group_a"], c["group_b"])
        return DEPTHS_DIFFER if c["window"] == full and _depths_differ(rows, pair) else ""

    return refuse


def _inside_reference(rows, lab: str, groups: Sequence[str] | None = None) -> str:
    """`INSIDE_REFERENCE` when window ``lab`` ends inside the slices the profiles are
    normalised to for a primary stack (of ``groups``, else all): it has no normalised AUC."""
    inside = max(
        (
            r["result"]["auc"][lab].get("inside_reference_slices", 0)
            for r in rows
            if r["role"] == ROLE_PRIMARY and (groups is None or r["group"] in groups)
        ),
        default=0,
    )
    return INSIDE_REFERENCE.format(inside) if inside else ""


def _reference_refusal(rows) -> Callable[[dict], str]:
    """`mann_whitney_contrasts`' ``refuse`` of a depth run: a pair of a window that ends
    inside the slices the profiles are normalised to (`INSIDE_REFERENCE`)."""
    return lambda c: _inside_reference(rows, c["window"], (c["group_a"], c["group_b"]))


def _censored_groups(rows) -> set[str]:
    """Groups with a primary stack whose λ lies beyond what it can measure (`write_omnibus_csv`'s rule)."""
    return {
        r["group"]
        for r in rows
        if r["role"] == ROLE_PRIMARY and r["result"]["fit"].bound_um is not None
    }


def _lambda_contrasts(rows) -> list[dict]:
    """The λ rows of `contrasts`: a pair with a censored group is listed not tested
    (`LAMBDA_CENSORED`, as the omnibus) and left out of the BH family across the pairs
    (two groups: a single test, q = p)."""
    lam = _lambda_by_group(rows)
    censored = _censored_groups(rows)
    untested = {"U": np.nan, "p": np.nan, "cliffs_delta": np.nan, "reason": LAMBDA_CENSORED}
    tests = [
        {**c, **untested} if {c["group_a"], c["group_b"]} & censored else c
        for c in mann_whitney_contrasts([(LAMBDA_METRIC, "", lam)])
    ]
    qs = stats.bh_fdr([c["p"] for c in tests])
    n_tested = sum(c["p"] == c["p"] for c in tests)
    correction = family_correction(n_tested, "group pairs")
    return [{**c, "q": float(q), "correction": correction} for c, q in zip(tests, qs)]


_CONTRAST_COLUMNS = [
    "metric",
    "window",
    "group_a",
    "group_b",
    "n_a",
    "n_b",
    "U",
    "p",
    "q",
    "cliffs_delta",
    "test",
    "correction",
    "reason",
    "n_partial",
    "same_as",
]


# no parenthesis inside: it is said in one
LAMBDA_CENSORED = (
    "some samples' λ lie beyond what their stack can measure, "
    "so they are right-censored and their order is not known"
)


def write_omnibus_csv(out: Path, rows: list[dict], windows: list[tuple]) -> bool:
    """With three or more groups, ``omnibus.csv`` (`stats_omnibus.write_omnibus_csv`):
    the Kruskal–Wallis test of the primary stacks' normalised AUC per window (named as
    ``auc_per_stack.csv`` names it) and of the accepted λ fits, which is listed not
    tested when any λ is censored (`LAMBDA_CENSORED`), as is the full-depth window when
    the stacks differ in depth (`DEPTHS_DIFFER`). Whether it was written."""
    labels = [window_label(w) for w in windows]
    per, censored = [], False
    for r in rows:
        if r["role"] != ROLE_PRIMARY:
            continue
        fit = r["result"]["fit"]
        censored = censored or fit.bound_um is not None
        auc = {f"{AUC_METRIC}_{lab}": r["result"]["auc"][lab]["normalized"] for lab in labels}
        lam = fit.lambda_um if fit.fit_ok else np.nan
        kept = {retention_column(d): v for d, v in r["result"].get("retention", {}).items()}
        per.append({"group": r["group"], **auc, LAMBDA_METRIC: lam, **kept})
    metrics = [*(f"{AUC_METRIC}_{lab}" for lab in labels), LAMBDA_METRIC]
    secondary = [retention_column(d) for d in _retention_depths(rows)]
    refused = {LAMBDA_METRIC: LAMBDA_CENSORED} if censored else {}
    for lab in labels:
        if why := _inside_reference(rows, lab):
            refused[f"{AUC_METRIC}_{lab}"] = why
    if depth.FULL in windows and _depths_differ(rows):
        refused[f"{AUC_METRIC}_{window_label(depth.FULL)}"] = DEPTHS_DIFFER
    return stats_omnibus.write_omnibus_csv(
        out, per, metrics, refused, secondary, stats_omnibus.SWITCHED_ON_NOUN
    )


def write_contrasts_csv(out: Path, tests: list[dict]) -> None:
    """One row per contrast (`contrasts` / `mann_whitney_contrasts`); only the header
    when there is none. A run with switched-on measures adds each row's ``family``."""
    columns = [*_CONTRAST_COLUMNS, *(["family"] if any("family" in c for c in tests) else [])]
    with open(out, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(columns)
        for c in tests:
            w.writerow([f"{c[k]:.6g}" if isinstance(c[k], float) else c[k] for k in columns])


def _print_welch(label: str, by_group: dict[str, list[float]]) -> None:
    """Print a descriptive two-group Welch contrast (``by_group`` has 2 groups); only
    when the manifest asks for parametric tests, the default being non-parametric (EXP-2)."""
    (ga, va), (gb, vb) = [(g, [v for v in vals if not np.isnan(v)]) for g, vals in by_group.items()]
    r = stats.welch_t(va, vb)
    result = (
        f"not tested ({r['reason']})"
        if r["reason"]
        else f"t={r['t']:.3f}, p={stats.stat_text(r['p'])}"
    )
    print(
        f"  {label} {ga} vs {gb}: {result} (n={len(va)},{len(vb)} — underpowered, descriptive only)"
    )


def _print_mann_whitney(label: str, c: dict, q: str = "") -> None:
    """Print a `contrasts` row: two-sided Mann–Whitney with Cliff's δ (and BH q when
    given), or why it was not tested (its ``reason``: too few samples, censored λ,
    depths that differ), never a NaN statistic."""
    if c["p"] != c["p"]:
        why = c.get("reason") or "too few samples"
        print(f"  {label} {c['group_a']} vs {c['group_b']}: not tested ({why})")
        return
    print(
        f"  {label} {c['group_a']} vs {c['group_b']}: U={c['U']:.1f}, p={stats.stat_text(c['p'])}, "
        f"Cliff's δ={c['cliffs_delta']:+.2f}{q} (n={c['n_a']},{c['n_b']})"
    )


def _print_skipped(n_groups: int, which: str = "") -> None:
    """Say why no contrast is printed: it needs two groups (``which`` qualifies them)."""
    print(
        f"  (contrasts skipped: {n_groups} group{'s' * (n_groups != 1)}{which}; "
        "a contrast needs at least 2)"
    )


def _pair(by_group: dict[str, list[float]], c: dict) -> dict[str, list[float]]:
    """The two groups of contrast row ``c``, from ``by_group``."""
    return {g: by_group[g] for g in (c["group_a"], c["group_b"])}


def print_auc_summary(
    rows: list[dict], windows: list[tuple], parametric: bool, tests: list[dict], unit: str = "µm"
) -> None:
    """Per-window normalised AUC by group; with two or more groups, the Mann–Whitney
    contrasts of ``tests``, one per pair (each preceded by Welch when ``parametric``).
    Windows are said in ``unit`` (slices when no stack gave a z-step)."""
    auc = [c for c in tests if c["metric"] == AUC_METRIC]
    for w in windows:
        by_group = _auc_by_group(rows, w)
        title = window_title(w) if unit == "µm" else window_title(w).replace("µm", unit)
        print(f"\n=== AUC {title} (normalised) ===")
        for g, vals in by_group.items():
            d = stats.describe(vals)
            print(
                f"  {g:8s} n={d['n']}  mean={d['mean']:8.2f}  sd={d['sd']:6.2f}  "
                f"values={[round(v, 1) for v in vals]}"
            )
        pairs = [c for c in auc if c["window"] == window_label(w)]
        if not pairs:
            _print_skipped(len(by_group))
        n_tested = sum(c["p"] == c["p"] for c in auc)
        family = f"across {n_tested} {across_pairs('windows', len(by_group))}"
        for c in pairs:
            if parametric:
                _print_welch("Welch t-test (parametric, requested)", _pair(by_group, c))
            _print_mann_whitney("Mann–Whitney", c, f", BH q={stats.stat_text(c['q'])} {family}")
            # a full-depth pair is tested only over stacks of one depth (`same_depth`), and
            # refused otherwise: neither compares less depth, so only a fixed window says so
            if c["n_partial"] and c["p"] == c["p"] and c["window"] != window_label(depth.FULL):
                n = c["n_partial"]
                which, its = (
                    ("1 stack covers", "its area is")
                    if n == 1
                    else (f"{n} stacks cover", "their areas are")
                )
                print(f"  ({which} only part of the window: {its} over the depth reached)")


def print_lambda_summary(
    rows: list[dict], parametric: bool, tests: list[dict], unit: str = "µm"
) -> None:
    """Per-group penetration constant λ and its Mann–Whitney contrasts from ``tests``,
    one per pair of groups with accepted fits (Welch too when ``parametric``), λ in
    ``unit`` (slices when no stack gave a z-step)."""

    def say(text: str) -> None:
        print(text if unit == "µm" else text.replace("µm", unit))

    say("\n=== Penetration constant λ (single-exponential fit, absolute profile) ===")
    for r in rows:
        fit = r["result"]["fit"]
        flag = "" if fit.fit_ok else "  [fit_ok=False]"
        if fit.censored == "above":  # right-censored, not missing: the true λ is longer
            flag += f"  [λ > {fit.bound_um:.4g} µm, the stack's depth: right-censored]"
        elif fit.censored == "below":
            flag += f"  [λ < {fit.bound_um:.4g} µm, the z-step: not resolved]"
        elif fit.censored == depth.TOO_FEW_SLICES:
            flag += (
                f"  [too few slices for λ: {fit.n_points}, at least {depth.MIN_FIT_SLICES} needed]"
            )
        # a λ with no value (censored, not fitted) is said by its flag, never printed as "nan"
        lam = f"{fit.lambda_um:7.2f} µm" if np.isfinite(fit.lambda_um) else "    —"
        say(
            f"  [{r['group']}/{r['role']}] {r['stack']}: λ={lam}  R²={r2_text(fit.r_squared, 4)}{flag}"
        )
    by_group = _lambda_by_group(rows)
    for g, vals in by_group.items():
        d = stats.describe(vals)
        if not d["n"]:
            say(f"  {g:8s} n=0  no measured λ (no accepted fit, or every λ beyond the stack)")
            continue
        sem = f"{d['sem']:5.2f}" if np.isfinite(d["sem"]) else "—"
        say(
            f"  {g:8s} n={d['n']}  λ mean={d['mean']:7.2f} µm  SEM={sem}  "
            f"values={[round(v, 1) for v in vals]}"
        )
    above = sorted(
        {
            r["group"]
            for r in rows
            if r["role"] == ROLE_PRIMARY and r["result"]["fit"].censored == "above"
        }
    )
    if above:
        say(
            f"  WARNING λ is longer than the stack in some stacks of {', '.join(above)}: "
            "right-censored, so their λ means (accepted fits only) are biased low and a "
            "λ ranking or trend is not reliable; compare the AUC, which is not censored."
        )
    lam_tests = [c for c in tests if c["metric"] == LAMBDA_METRIC]
    if not lam_tests:
        _print_skipped(len(by_group), " with an accepted λ fit")
        return
    # each λ pair with its q, as contrasts.csv has it: BH across the pairs
    # tested, a single test's q its p
    n_tested = sum(c["p"] == c["p"] for c in lam_tests)
    for c in lam_tests:
        if parametric:
            _print_welch("Welch t-test (parametric, requested) on λ,", _pair(by_group, c))
        q = (
            f", BH q={stats.stat_text(c['q'])} across {n_tested} group pairs"
            if n_tested > 1
            else ""
        )
        _print_mann_whitney("Mann–Whitney on λ,", c, q)
