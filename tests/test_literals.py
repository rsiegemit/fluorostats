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


def test_the_run_record_is_named_only_by_run_record():
    found = [
        f"{p.relative_to(SRC)}:{line}"
        for p in sorted(SRC.rglob("*.py"))
        if p.name != "run_record.py"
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


def _copy_ts() -> str:
    return (REPO / "gui" / "src" / "lib" / "copy.ts").read_text(encoding="utf-8")


def test_the_interfaces_levels_are_stats():
    # the significance level and the interval level: one home in each language, held equal here
    from fluorostats import stats

    copy = _copy_ts()
    alpha = re.search(r"export const ALPHA = ([\d.]+);", copy)
    ci = re.search(r"export const CI_LEVEL = ([\d.]+);", copy)
    assert alpha is not None and float(alpha[1]) == stats.ALPHA
    tol = re.search(r"export const ALPHA_REL_TOL = ([\d.e-]+);", copy)
    assert tol is not None and float(tol[1]) == stats.ALPHA_REL_TOL
    assert ci is not None and float(ci[1]) == stats.CI


def test_the_interfaces_trend_minimum_is_the_engines():
    # hardcoded r13 N5: the value the interface holds until the catalog is read is the engine's
    from fluorostats import stats_trend

    mirror = (REPO / "gui/src/lib/trendMin.ts").read_text(encoding="utf-8")
    shipped = re.search(r"const SHIPPED_TREND_MIN = (\d+);", mirror)
    assert shipped is not None and int(shipped[1]) == stats_trend.MIN_GROUPS


def test_the_interfaces_test_limits_are_the_catalogs():
    # hardcoded r15 G5, cycle lib #2 (SIN-2): the board, the table tests, the Record and Methods read
    # the omnibus minimum, the exact-p limit and the χ² group size the catalog serves; the values
    # shipped for before the catalog is read are the engine's
    from fluorostats import stats, stats_omnibus
    from fluorostats.gui.catalog import catalog

    mirror = (REPO / "gui/src/lib/omnibusMin.ts").read_text(encoding="utf-8")
    shipped = re.search(
        r"const SHIPPED: Limits = \{ omnibus_min_groups: (\d+), exact_max_n: (\d+), "
        r"chi2_min_size: (\d+), sd_below_n: (\d+) \};",
        mirror,
    )
    engine = (
        stats_omnibus.MIN_GROUPS,
        stats.EXACT_MAX_N,
        stats_omnibus.MIN_CHI2_SIZE,
        stats.SD_BELOW_N,
    )
    assert shipped is not None and tuple(map(int, shipped.groups())) == engine
    limits = [a.test_limits for a in catalog()]
    assert {tuple(t.values()) for t in limits} == {engine}
    # the SD-or-SEM rule of the board and the run's figures is the engine's alone
    for path in (
        "lib/copy.ts",
        "lib/methods.ts",
        "lib/methodsTests.ts",
        "features/results/chartModel.ts",
    ):
        assert "SD_BELOW_N = " not in (REPO / "gui/src" / path).read_text(encoding="utf-8")
    for path in ("components/settingsModel.ts", "features/results/board/omnibus.ts"):
        assert "_MIN = 3" not in (REPO / "gui/src" / path).read_text(encoding="utf-8")
        assert "_MIN_GROUPS = 3" not in (REPO / "gui/src" / path).read_text(encoding="utf-8")
    for path in ("lib/record.ts", "lib/methodsCommands.ts"):
        text = (REPO / "gui/src" / path).read_text(encoding="utf-8")
        assert "n >= 3" not in text and "groups >= 3" not in text
    commands = (REPO / "gui/src/lib/methodsCommands.ts").read_text(encoding="utf-8")
    assert "above 50 values" not in commands and "at least 5 in every" not in commands


def test_the_methods_exact_p_limit_and_whisker_minimum_are_the_engines():
    # hardcoded r14 R3/R4: Methods says how far Mann-Whitney p is exact (the catalog's
    # `exact_max_n`, above) and below how many stacks a depth figure draws no whisker, from
    # one constant held equal here
    from fluorostats import plots

    methods = "".join(
        (REPO / "gui/src/lib" / f).read_text(encoding="utf-8")
        for f in ("methods.ts", "methodsTests.ts")
    )
    sem = re.search(r"const SEM_MIN_N = (\d+);", methods)
    assert sem is not None and int(sem[1]) == plots.SEM_MIN_N
    assert "EXACT_MAX_N = " not in methods
    assert "for up to 50 samples" not in methods and "fewer than 3 stacks" not in methods


def test_the_methods_box_plot_minimum_is_the_engines():
    # hardcoded r15 G6: Methods says below how many samples a box plot draws them and their mean
    from fluorostats import plots

    methods = (REPO / "gui/src/lib/methodsLiveDead.ts").read_text(encoding="utf-8")
    box = re.search(r"const BOX_MIN_N = (\d+);", methods)
    assert box is not None and int(box[1]) == plots._BOX_MIN_N
    assert "fewer than 5 " not in methods


def test_the_figure_captions_fallback_test_is_the_engines():
    # hardcoded r13 L-m: an older table that names no test is captioned with the test this app writes
    from fluorostats import stats

    figure = (REPO / "gui/src/features/results/board/figure.ts").read_text(encoding="utf-8")
    test = re.search(r'const MANN_WHITNEY = "([^"]+)";', figure)
    assert test is not None and test[1] == stats.MANN_WHITNEY_TEST


def test_the_interfaces_trend_order_separator_is_the_engines():
    # hardcoded r13 L-d: the interface reads trend.csv's `order` by the separator table_stats writes
    from fluorostats import table_stats

    reader = (REPO / "gui/src/lib/trendOrder.ts").read_text(encoding="utf-8")
    sep = re.search(r'export const ORDER_SEP = "([^"]+)";', reader)
    assert sep is not None and sep[1] == table_stats.ORDER_SEP


def test_the_interfaces_same_depth_rule_is_the_engines():
    # hardcoded r12 L8: the interface's one same-depth rule (lib/sameDepth.ts) mirrors
    # depth_contrasts' tolerance; its constants held equal here
    from fluorostats import depth_contrasts

    mirror = (REPO / "gui/src/lib/sameDepth.ts").read_text(encoding="utf-8")
    same = re.search(r"const SAME_DEPTH = ([\d.e-]+);", mirror)
    rounding = re.search(r"const ROUNDING = ([\d.e-]+);", mirror)
    assert same is not None and float(same[1]) == depth_contrasts.SAME_DEPTH
    assert rounding is not None and float(rounding[1]) == depth_contrasts._ROUNDING


def test_no_interval_level_is_written_out():
    # every "95%" a message or label says is built from stats.CI
    found = [
        f"{p.relative_to(SRC)}:{line}  {s}"
        for p in sorted(SRC.rglob("*.py"))
        for line, s in _strings(p)
        if re.search(r"\b95 ?%", s)
    ]
    assert found == []


def test_the_app_is_named_only_by_gui_defaults():
    from fluorostats.gui_defaults import APP_NAME

    found = [
        f"{p.relative_to(SRC)}:{line}  {s}"
        for p in sorted(SRC.rglob("*.py"))
        if p.name != "gui_defaults.py"
        for line, s in _strings(p)
        if APP_NAME in s
    ]
    assert found == []
    app_name = (REPO / "gui" / "src" / "lib" / "appName.ts").read_text(encoding="utf-8")
    assert f'export const APP_NAME = "{APP_NAME}";' in app_name


def test_a_refused_file_is_refused_in_one_wording():
    # the server's refusal and the interface's (a picture it could not have) name the folders alike
    from fluorostats.gui.security import refusal
    from fluorostats.gui_defaults import APP_NAME

    assert (
        "export const OUTSIDE_READABLE = `outside the folders ${APP_NAME} may read`;" in _copy_ts()
    )
    assert f"outside the folders {APP_NAME} may read" in refusal(Path("/elsewhere/a.tif"), ())


def test_the_apps_runs_folder_is_named_alike_by_the_refusal_and_the_interface():
    # the server's question about writing into the data tells the user to keep the files in the
    # folder the interface's button of that name ("Keep in “FluoroStats runs”") keeps them in
    from fluorostats.gui.dataguard import RUN_REMEDY
    from fluorostats.gui_defaults import APP_NAME

    assert "export const RUNS_FOLDER = `${APP_NAME} runs`;" in _copy_ts()
    assert f"“{APP_NAME} runs”" in RUN_REMEDY[1]


def test_the_servers_words_quote_names_as_the_interface_does():
    # hardcoded r13 L-e: a name inside a message is in double curly quotes (“name”), as every screen
    # quotes it; never single curly quotes beside them in one notice
    found = [
        f"{p.relative_to(SRC)}:{line}"
        for p in sorted((SRC / "gui").glob("*.py"))
        for line, s in _strings(p)
        if "‘" in s or "’" in s
    ]
    assert found == []


# Two people's names joined in a test's or a ratio's name are joined by an en dash in prose
# ("Mann–Whitney"), as the interface writes them; the tables keep their ASCII hyphen in
# the ``test`` column (a value scripts match), so only docstrings and comments are held.
_HYPHENATED_NAMES = re.compile(
    r"\b(Mann-Whitney|Benjamini-Hochberg|Kruskal-Wallis|Jonckheere-Terpstra|Clark-Evans"
    r"|Shapiro-Wilk|Kolmogorov-Smirnov)\b"
)
# The modules held to it so far: the figure and colour modules. The lead adds each other
# module once its owner has spelled its prose (hardcoded r11 H-L5).
_DASH_MODULES = (
    "colors",
    "cli_figures",
    "cli_methods",
    "cli_quant",
    "depth_batch",
    "depth_figures",
    "domains_batch",
    "domains_figures",
    "figure_fit",
    "figure_text",
    "gui/catalog",
    "plots",
    "point_patterns",
    "projections",
    "pubfig",
    "report",
    "stats",
    "stats_combine",
    "stats_omnibus",
    "stats_trend",
    "power",
    "depth_contrasts",
    "gui/omnibus",
    "gui/commands",
    "gui/sweeps",
    "gui/repeats",
    "natural_order",
    "table_power",
    "table_stats",
    "viability_batch",
    "__init__",
)


def _prose(path: Path) -> list[tuple[int, str]]:
    """Every docstring and comment of a module, with its line."""
    import io
    import tokenize

    source = path.read_text(encoding="utf-8")
    tree = ast.parse(source)
    docs = [
        (node.body[0].lineno, node.body[0].value.value)
        for node in ast.walk(tree)
        if isinstance(node, ast.Module | ast.ClassDef | ast.FunctionDef | ast.AsyncFunctionDef)
        and node.body
        and isinstance(node.body[0], ast.Expr)
        and isinstance(node.body[0].value, ast.Constant)
        and isinstance(node.body[0].value.value, str)
    ]
    comments = [
        (tok.start[0], tok.string)
        for tok in tokenize.generate_tokens(io.StringIO(source).readline)
        if tok.type == tokenize.COMMENT
    ]
    # what the command line prints is prose too (hardcoded r12 L2)
    printed = [
        (part.lineno, part.value)
        for node in ast.walk(tree)
        if isinstance(node, ast.Call)
        and (getattr(node.func, "id", None) or getattr(node.func, "attr", None)) in _PRINTS
        for arg in node.args
        for part in ast.walk(arg)
        if isinstance(part, ast.Constant) and isinstance(part.value, str)
    ]
    return docs + comments + printed


# The calls that write to the terminal.
_PRINTS = ("print", "echo", "secho")


def test_prose_joins_two_names_with_an_en_dash():
    found = [
        f"{name}.py:{line}: {m[0]}"
        for name in _DASH_MODULES
        for line, text in _prose(SRC / f"{name}.py")
        for m in _HYPHENATED_NAMES.finditer(text)
    ]
    assert not found, found
    # the rule itself: a hyphen is caught in prose, an en dash and a table's value are not
    assert _HYPHENATED_NAMES.search("two-sided Mann-Whitney U")
    assert not _HYPHENATED_NAMES.search("two-sided Mann–Whitney U")


def _id_branches(tree: ast.AST, ids: set[str]) -> list[int]:
    """Lines comparing with an analysis id (`== "<id>"`, `!= "<id>"`, `in ("<id>", …)`)."""
    out = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Compare):
            continue
        sides = [node.left, *node.comparators]
        named = [
            e
            for s in sides
            for e in (s.elts if isinstance(s, ast.Tuple | ast.List | ast.Set) else [s])
            if isinstance(e, ast.Constant) and e.value in ids
        ]
        if named:
            out.append(node.lineno)
    return out


def test_the_interfaces_copies_of_engine_words_and_limits_are_the_engines():
    # gen-gui 18 (SIN-2): words and limits the interface holds as copies of the engine's
    from fluorostats import ground_truth, natural_order, viability
    from fluorostats.gui import sweep_start

    gui = REPO / "gui" / "src"
    names = (gui / "lib/names.ts").read_text(encoding="utf-8")
    greek = re.search(r'const GREEK = "([a-z ]+)"\.split\(" "\);', names)
    assert greek is not None and greek[1].split() == natural_order._GREEK
    # the label words as one alternation, "labels?" for label and labels
    label = re.search(r"const LABEL_NAME = /\(\?:\^\|\[\^0-9a-z\]\)\(\?:([a-z?|]+)\)", names)
    assert label is not None
    alternatives = label[1].split("|")
    said = {w.rstrip("?") for w in alternatives} | {w[:-2] for w in alternatives if w.endswith("?")}
    assert said == ground_truth.LABEL_WORDS
    labels = (gui / "features/analyze/labels.ts").read_text(encoding="utf-8")
    snr = re.search(r"const PEAKS_LOW_SNR = (\d+(?:\.\d+)?);", labels)
    assert snr is not None and float(snr[1]) == viability.LOW_SNR
    sweep = (gui / "features/results/sweep/sweepModel.ts").read_text(encoding="utf-8")
    most = re.search(r"export const MAX_VALUES = (\d+);", sweep)
    assert most is not None and int(most[1]) == sweep_start.MAX_VALUES


def test_the_server_decides_by_catalog_flags_never_by_an_analysis_id():
    # hardcoded r13 N4: a branch on an id (`kind != "depth"`) decides what a catalog flag says
    from fluorostats.gui.catalog import catalog

    ids = {a.id for a in catalog()}
    gui = SRC / "gui"
    found = [
        f"{p.name}:{line}"
        for p in sorted(gui.glob("*.py"))
        if p.name != "catalog.py"  # the ids' home
        for line in _id_branches(ast.parse(p.read_text(encoding="utf-8")), ids)
    ]
    assert not found, found
    first = sorted(ids)[0]
    assert _id_branches(ast.parse(f"x = kind in ({first!r}, 'other')"), ids) == [1]
    assert _id_branches(ast.parse(f"x = kind != {first!r}"), ids) == [1]
    assert _id_branches(ast.parse("x = kind == 'other'"), ids) == []
