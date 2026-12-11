"""Names the package shares have one home (the Python twin of gui literals.test.ts).

A file name written out a second time drifts from its home on the next rename: the run
record (`report.RUN_RECORD`) and the interface's copies of shared names are held here."""

from __future__ import annotations

import ast
import re
from pathlib import Path

from fluorostats import report

REPO = Path(__file__).resolve().parent.parent
SRC = REPO / "src" / "fluorostats"


def _strings(path: Path) -> list[tuple[int, str]]:
    """Every string constant of a module's code (docstrings are prose, so left out)."""
    tree = ast.parse(path.read_text(encoding="utf-8"))
    docs = {
        id(node.body[0].value)
        for node in ast.walk(tree)
        if isinstance(node, ast.Module | ast.ClassDef | ast.FunctionDef | ast.AsyncFunctionDef)
        and node.body
        and isinstance(node.body[0], ast.Expr)
        and isinstance(node.body[0].value, ast.Constant)
    }
    return [
        (node.lineno, node.value)
        for node in ast.walk(tree)
        if isinstance(node, ast.Constant) and isinstance(node.value, str) and id(node) not in docs
    ]


def test_the_run_record_is_named_only_by_report():
    found = [
        f"{p.relative_to(SRC)}:{line}"
        for p in sorted(SRC.rglob("*.py"))
        if p.name != "report.py"
        for line, s in _strings(p)
        if s == report.RUN_RECORD
    ]
    assert found == []


def test_the_interfaces_run_record_is_reports():
    analyses = (REPO / "gui" / "src" / "lib" / "analyses.ts").read_text(encoding="utf-8")
    assert f'export const RUN_RECORD = "{report.RUN_RECORD}";' in analyses
    # and the interface names it only through that constant
    gui = REPO / "gui" / "src"
    quoted = re.compile(rf"[\"'`]{re.escape(report.RUN_RECORD)}[\"'`]")
    found = [
        str(p.relative_to(gui))
        for p in sorted(gui.rglob("*.ts*"))
        if ".test." not in p.name and p.name != "analyses.ts" and quoted.search(p.read_text())
    ]
    assert found == []


# A hex colour inside a string: "#3584c9", "#333", or one in a longer string.
_HEX = re.compile(r"#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b")


def test_figure_colours_have_one_home():
    # every colour a figure draws in is named in colors.py (the board's palette, the house
    # palette and the figures' greys), so none drifts from the screen's on its own (the
    # interface's server, gui/, draws no figure)
    found = [
        f"{p.relative_to(SRC)}:{line}  {s}"
        for p in sorted(SRC.glob("*.py"))
        if p.name != "colors.py"
        for line, s in _strings(p)
        if _HEX.search(s)
    ]
    assert found == []


# The keywords a matplotlib call takes a colour by.
_COLOUR_KEYWORDS = {
    "c",
    "color",
    "colors",
    "edgecolor",
    "edgecolors",
    "ecolor",
    "facecolor",
    "facecolors",
    "markerfacecolor",
    "markeredgecolor",
    "mfc",
    "mec",
}


def test_no_figure_colour_is_named_in_place():
    # a colour given by name ("black", "white", "k") bypasses the hex check above: every
    # colour keyword of a drawing call takes a constant of colors.py, never a literal
    found = []
    for p in sorted(SRC.rglob("*.py")):
        if p.name == "colors.py":
            continue
        for node in ast.walk(ast.parse(p.read_text(encoding="utf-8"))):
            if not isinstance(node, ast.Call):
                continue
            for kw in node.keywords:
                v = kw.value
                literal = isinstance(v, ast.Constant) and isinstance(v.value, str)
                if kw.arg in _COLOUR_KEYWORDS and literal and v.value != "none":
                    found.append(f"{p.relative_to(SRC)}:{v.lineno}  {kw.arg}={v.value!r}")
    assert found == []


def test_the_found_colour_is_the_screens():
    from fluorostats import colors, qc

    tokens = (REPO / "gui" / "src" / "styles" / "tokens.css").read_text(encoding="utf-8")
    found = re.search(r"--found:\s*(#[0-9a-fA-F]{6})", tokens)
    assert found is not None and found[1].lower() == colors.FOUND_COLOR
    assert qc.MASK_OVERLAY_RGB == colors.FOUND_RGB
