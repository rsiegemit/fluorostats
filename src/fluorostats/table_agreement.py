"""Agreement between two methods on any results table (`fluorostats agreement`).

The table has one row per measured sample with two numeric columns, the same
quantity by two methods (e.g. a count by fluorostats and by hand). Every statistic
is the library's (`agreement.agreement_intervals`, `agreement.agreement_report`);
this module picks the rows, optionally splits them by a column, and lays the results
out as tidy tables: one row of statistics per subset (``agreement.csv``) and one row
per sample of the Bland-Altman coordinates (``agreement_points.csv``).

The difference is always ``a - b``, so a positive bias means method a reads higher.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
from scipy import stats as sps

from . import agreement, stats

CI = stats.CI  # every interval is a central 95% interval
ALL = "all rows"  # the subset name of every row together

COLUMNS = (
    "subset method_a method_b n bias bias_ci_low bias_ci_high sd_diff "
    "loa_lower loa_lower_ci_low loa_lower_ci_high loa_upper loa_upper_ci_low "
    "loa_upper_ci_high ccc ccc_ci_low ccc_ci_high icc icc_ci_low icc_ci_high "
    "pearson spearman ci"
).split()


def subsets(df: pd.DataFrame, by: str | None) -> list[tuple[str, pd.DataFrame]]:
    """``[(name, rows)]``: every row together, then, with ``by``, the rows of each of
    its values in order of first appearance (rows without one are in the first only)."""
    out = [(ALL, df)]
    if by is not None:
        labelled = df[df[by].notna()]
        out += [(str(v), labelled[labelled[by] == v]) for v in pd.unique(labelled[by])]
    return out


def agreement_tables(
    df: pd.DataFrame, a: str, b: str, by: str | None = None
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """``(agreement.csv, agreement_points.csv)`` of columns ``a`` and ``b`` of
    ``df``: the statistics of each subset (`subsets`), and every sample with both
    values as its Bland-Altman mean and difference (with its subset under ``by``)."""
    rows = []
    for name, sub in subsets(df, by):
        stats = agreement.agreement_intervals(sub[a], sub[b], CI)
        rep = agreement.agreement_report(sub[a], sub[b])
        row = {"subset": name, "method_a": a, "method_b": b, **stats}
        rows.append({**row, "pearson": rep["pearson"], "spearman": rep["spearman"], "ci": CI})
    paired = df[df[a].notna() & df[b].notna()]
    points = pd.DataFrame(
        {
            "subset": paired[by].astype(str) if by else ALL,
            "a": paired[a].astype(float),
            "b": paired[b].astype(float),
            "mean": (paired[a] + paired[b]) / 2,
            "difference": paired[a] - paired[b],
        }
    )
    return pd.DataFrame(rows)[COLUMNS], points.reset_index(drop=True)


# The level of the one-sample t-test of zero bias, Bonferroni-corrected over the methods ranked.
RANK_ALPHA = stats.ALPHA
RANKING_COLUMNS = (
    "method reference n mae mean_bias residual_sd bias_p bonferroni_alpha unbiased ccc spearman "
    "bias_ci_low bias_ci_high"
).split()


def ranking(df: pd.DataFrame, methods: list[str], reference: str) -> pd.DataFrame:
    """``agreement_ranking.csv``: each method against ``reference``, best first by mean
    absolute error: n, MAE, mean bias (method - reference), residual SD (ddof 1), the
    two-sided one-sample t-test p of zero bias, its Bonferroni level (``RANK_ALPHA``
    over the methods) and ``unbiased`` (p above it: no significant bias, which is not
    evidence of no bias), plus Lin's CCC, Spearman's rho and the mean bias's 95%
    t-interval (``bias_ci_low``, ``bias_ci_high``; NaN below two samples)."""
    alpha = RANK_ALPHA / len(methods)
    rows = []
    for m in methods:
        both = df[[m, reference]].dropna()
        x, ref = both[m].to_numpy(float), both[reference].to_numpy(float)
        res = x - ref
        p = float(sps.ttest_1samp(res, 0).pvalue) if res.size > 1 else float("nan")
        half = (
            float(sps.t.ppf(0.975, res.size - 1) * res.std(ddof=1) / np.sqrt(res.size))
            if res.size > 1
            else float("nan")
        )
        bias = float(res.mean()) if res.size else float("nan")
        rows.append(
            {
                "method": m,
                "reference": reference,
                "n": int(res.size),
                "mae": float(np.abs(res).mean()) if res.size else float("nan"),
                "mean_bias": bias,
                "residual_sd": float(res.std(ddof=1)) if res.size > 1 else float("nan"),
                "bias_p": p,
                "bonferroni_alpha": alpha,
                "unbiased": bool(p > alpha),
                "ccc": agreement.lins_ccc(x, ref),
                "spearman": agreement.agreement_report(x, ref)["spearman"],
                "bias_ci_low": bias - half,
                "bias_ci_high": bias + half,
            }
        )
    return pd.DataFrame(rows, columns=RANKING_COLUMNS).sort_values("mae", kind="stable")


def bias_verdict(row: dict) -> str:
    """A ranking row's bias in words, by both of its readings: the t-test at the
    Bonferroni level (``unbiased`` False: significant) and the uncorrected 95% CI,
    which can exclude 0 when the corrected test does not."""
    if not row["unbiased"]:
        return "significant bias"
    if row["bias_ci_low"] > 0 or row["bias_ci_high"] < 0:
        return f"bias by the {CI:.0%} CI only, not significant after Bonferroni"
    return "no bias detected"


RATIO_COLUMNS = (
    "subset method_a method_b n n_left_out ratio ratio_ci_low ratio_ci_high "
    "loa_ratio_lower loa_ratio_upper ci"
).split()


def ratio_table(df: pd.DataFrame, a: str, b: str, by: str | None = None) -> pd.DataFrame:
    """``agreement_ratio.csv``: Bland-Altman on the log scale, for a proportional offset
    (one method reading, say, 1.7 times the other): per subset (`subsets`), the
    geometric mean ratio a / b with its ``CI`` interval and the 95% limits of agreement
    of the ratio, each the exponential of `agreement.bland_altman_ci`'s on log a and
    log b. Samples where either value is not above 0 are left out and counted."""
    rows = []
    for name, sub in subsets(df, by):
        both = sub[[a, b]].dropna()
        pos = both[(both[a] > 0) & (both[b] > 0)]
        ba = agreement.bland_altman_ci(
            np.log(pos[a].to_numpy(float)), np.log(pos[b].to_numpy(float)), CI
        )
        rows.append(
            {
                "subset": name,
                "method_a": a,
                "method_b": b,
                "n": ba["n"],
                "n_left_out": len(both) - len(pos),
                "ratio": float(np.exp(ba["bias"])),
                "ratio_ci_low": float(np.exp(ba["bias_ci_low"])),
                "ratio_ci_high": float(np.exp(ba["bias_ci_high"])),
                "loa_ratio_lower": float(np.exp(ba["loa_lower"])),
                "loa_ratio_upper": float(np.exp(ba["loa_upper"])),
                "ci": CI,
            }
        )
    return pd.DataFrame(rows, columns=RATIO_COLUMNS)


def summary_line(row: dict) -> str:
    """One printed line for a row of agreement.csv."""
    nums = [f"{k}={row[k]:.4g}" for k in ("bias", "loa_lower", "loa_upper", "ccc", "icc")]
    return f"{row['method_a']} vs {row['method_b']}, n={row['n']}: {', '.join(nums)}"


__all__ = [
    "ALL",
    "CI",
    "COLUMNS",
    "RANKING_COLUMNS",
    "RATIO_COLUMNS",
    "agreement_tables",
    "ranking",
    "ratio_table",
    "subsets",
    "summary_line",
]
