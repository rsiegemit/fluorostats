"""Figure 6 with the hydrogel as the unit — the same layout as fig6_applications.py.

Each point is a hydrogel (n = 6 per group, ``producers/fig6_units.py``) and every mean,
SEM and test is over hydrogels: the regions of a hydrogel imaged twice (72 h #2 and #3)
are averaged and drawn as small open markers joined to it; a second region whose
hydrogel the record does not name (4 h #7, day 1 #7) is drawn as a small open marker
on its own and left out of every statistic. Panel a reads
``results/fig6_depth_group_summary_per_hydrogel.csv``; the rest derive from the per-stack
tables and their ``unit`` column. Panel c, as in Figure 6, needs ``$FIG6_LIVEDEAD_DIR``.
Run:  python3.13 benchmarks/fig6_applications_per_hydrogel.py [output folder]
Outputs PDF+PNG to the folder (default figures/main/) plus a .txt caption.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

import numpy as np
from scipy import stats

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "producers"))
import fig6_applications as A  # noqa: E402
import figstyle as F  # noqa: E402
from fig6_units import assigned, per_hydrogel  # noqa: E402
from fluorostats.stats import mann_whitney  # noqa: E402

NAME = "fig6_applications_per_hydrogel"
STACK_AUC, STACK_V = A.primary_auc(), A.viability()
HYD_AUC, HYD_V = per_hydrogel(STACK_AUC), per_hydrogel(STACK_V)
_table = A.table


def hyd_table(stem):
    return _table(f"{stem}_per_hydrogel" if stem == "depth_group_summary" else stem)


def live_mwu(v):
    """Exact two-sided Mann–Whitney (the library's), as the paper reports it."""
    r = mann_whitney(
        A.col(v, "Day 1", "live_cov_pct"), A.col(v, "Day 5", "live_cov_pct"), method="exact"
    )
    return r["u"], r["p"]


# the Figure 6 panels, drawn from the per-hydrogel values
A.primary_auc, A.viability, A.table, A.live_mwu = (
    (lambda: HYD_AUC),
    (lambda: HYD_V),
    hyd_table,
    live_mwu,
)


def open_marker(ax, x, y, color):
    ax.plot(x, y, "o", ms=3.2, mfc="white", mec=color, mew=0.8, zorder=4)


def regions_b(ax):
    """Panel b: each region of a hydrogel imaged twice, joined to its hydrogel's point;
    an unassigned second region alone."""
    base = HYD_AUC.loc[HYD_AUC.group == "4h", "auc_normalized_0_200um"].mean()
    pts = np.vstack([c.get_offsets() for c in ax.collections if len(c.get_offsets())])
    s = STACK_AUC.assign(fold=STACK_AUC.auc_normalized_0_200um / base)
    for i, g in enumerate(A.GROUPS):
        for u, h in (
            HYD_AUC[(HYD_AUC.group == g) & (HYD_AUC.n_regions > 1)].set_index("unit").iterrows()
        ):
            yh = h.auc_normalized_0_200um / base
            xh = pts[np.argmin(np.abs(pts[:, 1] - yh) + 10 * np.abs(pts[:, 0] - i))][0]
            for k, y in enumerate(s.loc[s["unit"] == u, "fold"]):  # regions side by side
                x = i + 0.24 + 0.09 * k
                ax.plot([xh, x], [yh, y], color=A.BLUE, lw=0.6, alpha=0.7, zorder=3)
                open_marker(ax, x, y, A.BLUE)
        for y in s.loc[(s.group == g) & ~assigned(s["unit"]), "fold"]:
            open_marker(ax, i + 0.27, y, A.BLUE)


def regions_d(ax):
    """Panel d: the unassigned day-1 region, live and dead, beside its group."""
    s = STACK_V[~assigned(STACK_V["unit"])]
    for di, g in enumerate(A.DAYS):
        for kind, color, x in (("live", A.LIVE, di - 0.16), ("dead", A.DEAD, di + 0.16)):
            for y in s.loc[s.group == g, f"{kind}_cov_pct"]:
                open_marker(ax, x + 0.11, y, color)


def caption_text(v):
    """The caption, every number computed from the fig6_* tables over hydrogels."""

    def m(g, k):
        return A.col(v, g, k).mean()

    def both(k):
        return m("Day 1", k), m("Day 5", k)

    n1, n5 = len(A.col(v, "Day 1", "live_cov_pct")), len(A.col(v, "Day 5", "live_cov_pct"))
    lc, dc, dn = both("live_cov_pct"), both("dead_cov_pct"), both("live_density_permm2")
    ar, ct, mip = (
        both("viability_area"),
        both("viability_count_consensus"),
        both("overestimate_mip"),
    )
    modes = ["viability_cc", "viability_watershed", "viability_maxima"]
    spread = [
        float(
            (v.loc[v.group == g, modes].max(axis=1) - v.loc[v.group == g, modes].min(axis=1)).mean()
        )
        for g in A.DAYS
    ]
    tests = {
        k: mann_whitney(A.col(v, "Day 1", k), A.col(v, "Day 5", k), method="exact")
        for k in ("live_cov_pct", "live_density_permm2", "dead_cov_pct")
    }
    a = HYD_AUC
    rho, prho = stats.spearmanr(a.group.map(A.TIME_H), a.auc_normalized_0_200um)
    gs = hyd_table("depth_group_summary")
    r240 = [
        float(np.interp(240, gs[gs.group == g].depth_um, gs[gs.group == g].normalized_mean)) * 100
        for g in A.GROUPS
    ]
    lam = _table("depth_lambda_timecourse_per_hydrogel").set_index("group")
    return (
        f"Figure 6 (hydrogel as the unit) | fluorostats applied to two laboratory GelMA assays; each point "
        f"is a hydrogel and every mean, SEM and test is over hydrogels. The two regions imaged of one 72 h "
        f"hydrogel are averaged (small open markers joined to it); the second regions of one 4 h and one "
        f"day-1 hydrogel, whose hydrogel is not recorded, are drawn as small open markers and left out. "
        f"(a,b) FITC-dextran (2000 kDa) penetration time course (n = "
        f"{', '.join(str((a.group == g).sum()) for g in A.GROUPS)} hydrogels at 4/12/24/72 h). "
        f"(a) Normalized retention vs depth (mean +/- SEM over hydrogels); retention at 240 um "
        f"{'/'.join(f'{r:.0f}' for r in r240)}%. (b) AUC (0-200 um) as fold change on 4 h: surface-normalized "
        f"(blue; hydrogels, mean +/- SEM) rises monotonically (Spearman rho = {rho:.3f}, p = {prho:.1e}, "
        f"n = {len(a)}); raw absolute intensity (grey) does not, because acquisition gain differed. Guarded "
        f"lambda {lam.loc['4h', 'guarded_lambda_mean']:.0f} um (4 h) and "
        f"{lam.loc['12h', 'guarded_lambda_mean']:.0f} um (12 h); at 24 and 72 h the unguarded fit returns "
        f"{lam.loc['24h', 'naive_repr_lambda']:.0f} and {lam.loc['72h', 'naive_repr_lambda']:.0f} um. "
        f"(c-e) Live/Dead of HUVECs on GelMA, day 1 (n = {n1}) vs day 5 (n = {n5} hydrogels); live FDA, "
        f"dead PI. (c) Representative maximum-intensity projections, matched display range, field "
        f"{A.FOV_UM:.0f} um. (d) Live coverage {lc[0]:.2f} -> {lc[1]:.2f}% ({lc[1] / lc[0]:.2f}x; exact "
        f"two-sided Mann-Whitney U = {tests['live_cov_pct']['u']:.0f}, p = {tests['live_cov_pct']['p']:.2g}); "
        f"dead coverage changes little ({dc[0]:.2f} -> {dc[1]:.2f}%, p = {tests['dead_cov_pct']['p']:.2g}); "
        f"points are hydrogels, bars mean +/- SEM. Live density {dn[0]:.1f} -> {dn[1]:.1f} cells/mm^2 "
        f"({dn[1] / dn[0]:.2f}x, p = {tests['live_density_permm2']['p']:.2g}). (e) Area-based viability "
        f"({ar[0]:.3f} -> {ar[1]:.3f}) and count-based consensus ({ct[0]:.3f} -> {ct[1]:.3f}) separate, gap "
        f"{ar[0] - ct[0]:.3f} -> {ar[1] - ct[1]:.3f}; the spread across counting modes widens "
        f"{spread[0]:.2f} -> {spread[1]:.2f} (day-5 modes cc {m('Day 5', modes[0]):.2f}, watershed "
        f"{m('Day 5', modes[1]):.2f}, maxima {m('Day 5', modes[2]):.2f}); the projection overstates coverage "
        f"{mip[0]:.2f}x (day 1) and {mip[1]:.2f}x (day 5)."
    )


def main():
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else F.MAIN
    fig, sfs = A.build()
    regions_b(sfs[0].axes[1])
    regions_d(sfs[1].axes[2])
    F.save(fig, NAME, folder=out, tight=False)
    F.caption(NAME, caption_text(HYD_V), folder=out)


if __name__ == "__main__":
    main()
