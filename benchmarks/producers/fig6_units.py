"""The hydrogel, the independent unit, of each Figure 6 stack.

Both laboratory datasets have six hydrogels per time point; a stack beyond six is a
second region of a hydrogel already imaged:

- dextran 72 h: ``72h #2`` and ``72h #3`` (files ``72 h (2)`` and ``72 h (3)``, acquired
  as ``1_1`` and ``1_2``; 105 and 100 sections) are two regions of one hydrogel;
- dextran 4 h ``4h #7`` and Live/Dead day 1 ``Day1 #7`` (``DAY1_SET_ASIDE``) are each a
  second region of a hydrogel the acquisition record does not name, so their unit is
  ``4h-H?`` and ``Day1-H?`` and they are set aside in the per-hydrogel analysis;
- every other stack is one hydrogel.

``unit`` names a hydrogel after the stack of its first region (``72h #2`` and
``72h #3`` are both ``72h-H2``), as the ``unit`` column of the data deposit's stack
listing does; a hydrogel's value is the mean over its regions.
"""

from __future__ import annotations

import pandas as pd

# the day-1 stack set aside: "Day1 #7" (file (7)), or "Day1 #1" if the seventh acquired is file (1);
# after changing it, rerun producers/fig6_tables.py and fig6_applications.py
DAY1_SET_ASIDE = "Day1 #7"
SECOND_REGION_UNNAMED = frozenset({"4h #7", DAY1_SET_ASIDE})
SAME_HYDROGEL = {"72h #3": "72h #2"}
RULE = (
    f"hydrogel = independent unit: 4h #7 and {DAY1_SET_ASIDE} (second regions of unnamed "
    "hydrogels) set aside; 72h #2 and 72h #3 (two regions of one hydrogel) averaged"
)


def unit(stack: str) -> str:
    """The hydrogel id of ``stack`` (``"<group> #<k>"``): ``<group>-H<k>``, or ``<group>-H?``
    for a second region of an unnamed hydrogel."""
    group, k = SAME_HYDROGEL.get(stack, stack).split(" #")
    return f"{group}-H{'?' if stack in SECOND_REGION_UNNAMED else k}"


def assigned(units: pd.Series) -> pd.Series:
    """Whether each unit names a hydrogel (not ``-H?``)."""
    return ~units.str.endswith("?")


def add_unit(df: pd.DataFrame) -> pd.DataFrame:
    """``df`` with a ``unit`` column after ``stack`` (replacing any already there)."""
    out = df.drop(columns="unit", errors="ignore")
    out.insert(out.columns.get_loc("stack") + 1, "unit", out["stack"].map(unit))
    return out


def per_hydrogel(df: pd.DataFrame, by: tuple[str, ...] = ()) -> pd.DataFrame:
    """One row per hydrogel (and per ``by`` value): the mean of each numeric column over
    its regions, with ``n_regions``; unassigned second regions are left out."""
    d = add_unit(df)
    d = d[assigned(d["unit"])]
    keys = ["group", "unit", *by]
    num = [c for c in d.select_dtypes("number").columns if c not in keys]
    g = d.groupby(keys, sort=False)
    return g[num].mean().join(g.size().rename("n_regions")).reset_index()
