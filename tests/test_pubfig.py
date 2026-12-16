import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pytest  # noqa: E402

from fluorostats.colors import board_colors  # noqa: E402
from fluorostats import agreement, pubfig  # noqa: E402


@pytest.fixture(autouse=True)
def _close_figures():
    yield
    plt.close("all")


def test_apply_style_sets_compact_rcparams():
    pubfig.apply_style()
    assert plt.rcParams["pdf.fonttype"] == 42
    assert plt.rcParams["axes.labelsize"] == pubfig.FS["label"]
    assert plt.rcParams["axes.spines.top"] is False
    pubfig.apply_style(font_scale=2.0)
    assert plt.rcParams["axes.labelsize"] == 2 * pubfig.FS["label"]
    plt.rcdefaults()


def test_the_figure_typeface_is_one_list():
    """The themes draw with `FIGURE_FONTS` (the compact one bundled-first), and the
    interface's exported figures (`--fig-font`) name the same list, then the CJK and
    emoji fallbacks a figure's text gets here (`figure_text.FALLBACK_FONTS`)."""
    import re
    from pathlib import Path

    from fluorostats import figure_text

    assert pubfig._HOUSE_RC["font.sans-serif"] == list(pubfig.FIGURE_FONTS)
    assert pubfig._compact_rc(1.0)["font.sans-serif"] == ["DejaVu Sans", "Arial", "Helvetica"]
    names = dict.fromkeys([*pubfig.FIGURE_FONTS, *figure_text.FALLBACK_FONTS])
    stack = ", ".join(f'"{n}"' if " " in n else n for n in names) + ", sans-serif"
    tokens = Path(__file__).parents[1] / "gui" / "src" / "styles" / "tokens.css"
    css = re.search(r"--fig-font:\s*([^;]+);", tokens.read_text(encoding="utf-8"))
    assert css is not None and css.group(1) == stack


def test_the_export_resolution_is_the_interfaces():
    """The PNG resolution the library exports at is the interface's figures' too."""
    import re
    from pathlib import Path

    figure = Path(__file__).parents[1] / "gui/src/features/results/board/figure.ts"
    ts = re.search(r"export const EXPORT_DPI = (\d+);", figure.read_text(encoding="utf-8"))
    assert ts is not None and int(ts.group(1)) == pubfig.EXPORT_DPI
    assert pubfig._compact_rc(1.0)["savefig.dpi"] == pubfig.EXPORT_DPI


def test_the_print_geometry_is_the_interfaces():
    """A journal's column widths and the units per inch are the board's (figure.ts), so a
    run's own figures and the board's export of the same chart come out one width."""
    import re
    from pathlib import Path

    from fluorostats import plots

    ts = (Path(__file__).parents[1] / "gui/src/features/results/board/figure.ts").read_text(
        encoding="utf-8"
    )
    columns = re.search(r"const COLUMN_MM = \{([^}]*)\}", ts)
    assert columns is not None
    pairs = dict(re.findall(r"(\w+):\s*(\d+)", columns[1]))
    assert {k: int(v) for k, v in pairs.items()} == pubfig.COLUMN_MM
    mm = re.search(r"export const MM_PER_INCH = ([\d.]+);", ts)
    pt = re.search(r"export const PT_PER_INCH = (\d+);", ts)
    assert mm is not None and float(mm[1]) == pubfig.MM_PER_INCH
    assert pt is not None and int(pt[1]) == pubfig.PT_PER_INCH
    assert plots._MAX_WIDTH_IN * pubfig.MM_PER_INCH == pytest.approx(pubfig.COLUMN_MM["two"])
    assert pubfig._compact_rc(1.0)["figure.dpi"] == pubfig.SCREEN_DPI


def test_unknown_theme_is_refused():
    with pytest.raises(ValueError, match="theme must be one of \\('compact', 'house'\\)"):
        pubfig.apply_style("poster")


def test_save_figure_writes_each_path_at_its_dpi_and_closes(tmp_path):
    from PIL import Image

    fig = plt.figure(figsize=(1, 1))
    out = tmp_path / "new" / "f"
    pubfig.save_figure(
        fig, {out.with_suffix(".png"): 50, tmp_path / "f2.png": 100, out.with_suffix(".pdf"): None}
    )
    assert Image.open(out.with_suffix(".png")).size == (50, 50)
    assert Image.open(tmp_path / "f2.png").size == (100, 100)
    assert out.with_suffix(".pdf").exists()
    assert not plt.fignum_exists(fig.number)


def test_save_figure_writes_vector_files_without_a_creation_date(tmp_path):
    def draw(name: str) -> bytes:
        fig = plt.figure(figsize=(1, 1))
        fig.gca().plot([0, 1], [0, 1])
        pubfig.save_figure(fig, {tmp_path / name: None})
        return (tmp_path / name).read_bytes()

    pdf = draw("a.pdf")
    assert b"/CreationDate" not in pdf
    # the same figure is the same bytes, whenever and wherever it is drawn
    assert draw("b.pdf") == pdf
    assert b"<dc:date>" not in draw("a.svg")


@pytest.mark.parametrize("xanchor", [None, 0.03])
def test_panel_draws_letter_and_title(xanchor):
    fig, ax = plt.subplots()
    pubfig.panel(ax, "a", "recovery", xanchor=xanchor)
    texts = [t.get_text() for t in ax.texts]
    assert texts == ["a", "recovery"]
    pubfig.panel(ax, "b", xanchor=xanchor)  # no title -> letter only
    assert [t.get_text() for t in ax.texts][-1] == "b"


def test_imnorm_maps_percentiles_to_unit_range():
    a = np.arange(1000.0)
    n = pubfig.imnorm(a)
    assert n.min() == 0.0 and n.max() == 1.0


def test_image_axes_strips_ticks_and_frames():
    fig, ax = plt.subplots()
    pubfig.image_axes(ax)
    assert list(ax.get_xticks()) == [] and list(ax.get_yticks()) == []
    assert all(sp.get_visible() for sp in ax.spines.values())


@pytest.mark.parametrize("width", [1, 3])
def test_outline_and_fill_overlay_rgba(width):
    fig, ax = plt.subplots()
    lab = np.zeros((20, 20), int)
    lab[5:12, 5:12] = 1
    pubfig.outline(ax, lab, (1, 0, 0), width=width)
    pubfig.fill_mask(ax, lab, (0, 1, 0))
    assert len(ax.images) == 2
    assert ax.images[0].get_array().shape == (20, 20, 4)


def test_composite2ch_is_rgb_in_unit_range():
    rng = np.random.default_rng(0)
    rgb = pubfig.composite2ch(rng.random((8, 8)), rng.random((8, 8)))
    assert rgb.shape == (8, 8, 3)
    assert rgb.min() >= 0.0 and rgb.max() <= 1.0


@pytest.mark.parametrize(
    "loc,center", [("lower right", False), ("upper left", False), ("lower left", True)]
)
def test_scalebar_label_stays_on_bar(loc, center):
    fig, ax = plt.subplots()
    ax.imshow(np.zeros((100, 200)))
    pubfig.scalebar(ax, 50, "20 µm", loc=loc, center_label=center)
    assert ax.texts[0].get_text() == "20 µm"
    assert ax.texts[0].get_ha() == ("center" if center else ("right" if "right" in loc else "left"))


@pytest.mark.parametrize("layout,tight", [(None, True), ("constrained", True), (None, False)])
def test_save_and_caption_write_into_new_folder(tmp_path, layout, tight):
    out = tmp_path / "figs" / "main"
    fig = plt.figure(figsize=(2, 1.5), layout=layout)
    fig.add_subplot().plot([0, 1])
    pubfig.save(fig, "f1", out, tight=tight)
    pubfig.caption("f1", "  Caption text.  ", out)
    assert (out / "f1.pdf").exists() and (out / "f1.png").exists()
    assert (out / "f1.txt").read_text() == "Caption text.\n"


def test_lollipop_orders_and_highlights():
    fig, ax = plt.subplots()
    order = pubfig.lollipop(
        ax,
        ["otsu", "fluorostats", "li"],
        [0.91, 0.95, 0.93],
        los=[0.9, 0.94, 0.92],
        his=[0.92, 0.96, 0.94],
    )
    assert order == ["fluorostats", "li", "otsu"]
    order2 = pubfig.lollipop(
        ax, ["a", "b"], [0.5, 0.7], colors=["red", "blue"], floor=0.4, ascending=True
    )
    assert order2 == ["a", "b"]


@pytest.mark.parametrize("annotate", [True, False])
def test_bland_altman_panel_matches_agreement(annotate):
    rng = np.random.default_rng(1)
    a, b = rng.normal(5, 1, 30), rng.normal(5.3, 1, 30)
    fig, ax = plt.subplots()
    bias, loa = pubfig.bland_altman(ax, a, b, annotate=annotate)
    ref = agreement.bland_altman(a, b)
    assert bias == ref["bias"]
    assert loa == pytest.approx(1.96 * ref["sd_diff"])
    assert len(ax.texts) == (1 if annotate else 0)


@pytest.mark.parametrize("x,expected", [(382.6, 380), (14.8, 15), (0, 0.0), (-7.77, -7.8)])
def test_round_sig(x, expected):
    assert pubfig.round_sig(x) == expected


def test_palette_keys():
    for k in ["primary", "accent", "ink", "paper", "grid"]:
        assert pubfig.PALETTE[k].startswith("#")
    assert {"mesh", "background"} <= set(pubfig.DARK_PALETTE)


def test_group_colors_are_the_boards_whatever_the_names():
    # H4: one condition palette for every figure path (scripts included)
    names = ["Sample A", "Control", "Gel 2", "Alginate", "Hollow", "Collagen"]
    colors = pubfig.group_colors(names)
    assert list(colors) == names
    assert colors == board_colors(names)
    assert list(pubfig.group_colors(["x", "y"]).values()) == list(
        pubfig.group_colors(["Hollow", "Glass"]).values()
    )  # no name is special
    grey = pubfig.group_colors(["Day 1", "Day 3", "Day 7"], control="Day 3")
    assert grey == board_colors(["Day 1", "Day 3", "Day 7"], "Day 3")
    assert pubfig.group_colors(["A"], {"A": "#123456"}, control="A") == {"A": "#123456"}


def test_darken_and_lighten_move_away_from_the_colour():
    assert pubfig.darken("#888888", 0.2) != "#888888" != pubfig.lighten("#888888", 0.2)


@pytest.mark.parametrize("k, coverage", [(1.96, "95%"), (2.576, "99%"), (1.0, "68%")])
def test_bland_altman_names_the_coverage_of_its_limits(k, coverage):
    # Regression (L8): the label said "95% LoA" whatever loa_k was.
    fig, ax = plt.subplots()
    pubfig.bland_altman(ax, [1.0, 2.0, 3.0, 4.0], [1.1, 2.3, 2.8, 4.2], loa_k=k)
    assert f"({coverage} LoA)" in ax.texts[0].get_text()


def test_text_sizes_come_from_the_one_font_scale():
    # L8: FS said "never hardcode sizes" while 5.6 and 6 were typed at the call sites.
    fig, ax = plt.subplots()
    pubfig.lollipop(ax, ["a", "b"], [0.9, 0.95])
    pubfig.scalebar(ax, 0.01, "1 µm")
    sizes = {t.get_fontsize() for t in ax.texts}
    assert sizes == {pubfig.FS["value"], pubfig.FS["annot"]}
    assert {t.get_fontsize() for t in ax.get_yticklabels()} == {pubfig.FS["tick"]}


def test_composite2ch_colours_gamma_and_background_are_parameters():
    rng = np.random.default_rng(3)
    live, dead = rng.random((2, 16, 16))
    default = pubfig.composite2ch(live, dead)
    g, r = pubfig.imnorm(live), pubfig.imnorm(dead)
    np.testing.assert_array_equal(default, np.clip(np.dstack([r + 0.1 * g, g, r]), 0, 1))
    bg = np.array([0.2, 0.2, 0.2])
    rgb = pubfig.composite2ch(
        live, None, live_rgb=(0.0, 1.0, 0.0), clip=(0, 100), gamma=0.5, background=bg
    )
    n = pubfig.imnorm(live, 0, 100) ** 0.5
    np.testing.assert_allclose(rgb[..., 1], np.clip(n + (1 - n) * 0.2, 0, 1))
    np.testing.assert_allclose(rgb[..., 0], (1 - n) * 0.2)
    # a display range given per channel replaces the percentiles
    fixed = pubfig.composite2ch(live, dead, levels=((0.25, 0.75), (0.0, 0.5)))
    np.testing.assert_allclose(fixed[..., 1], np.clip((live - 0.25) / 0.5, 0, 1), atol=1e-6)
    r = np.clip(dead / 0.5, 0, 1)
    np.testing.assert_allclose(fixed[..., 2], r, atol=1e-6)


def test_caption_is_written_as_utf8(tmp_path):
    # W1: text files are opened as UTF-8, never in the locale's encoding.
    import os
    import subprocess
    import sys
    from pathlib import Path

    code = (
        "import warnings\nwarnings.filterwarnings('error', category=EncodingWarning, module='fluorostats')\n"
        f"from fluorostats import pubfig\npubfig.caption('f', 'λ in µm', {str(tmp_path)!r})"
    )
    env = {**os.environ, "PYTHONPATH": str(Path(pubfig.__file__).parents[1])}
    flags = ["-X", "warn_default_encoding"]
    res = subprocess.run(
        [sys.executable, *flags, "-c", code], env=env, capture_output=True, text=True
    )
    assert res.returncode == 0, res.stderr[-2000:]
    assert (tmp_path / "f.txt").read_bytes() == "λ in µm\n".encode("utf-8")


def test_a_figure_is_laid_out_alike_on_a_screen_of_any_pixel_ratio():
    # a macOS window canvas doubles the figure's dpi on a Retina screen; laid out there a
    # figure drawn in this process differed by a pixel from one drawn in a worker
    def laid_out(ratio):
        fig, grid = plt.subplots(2, 2, figsize=(4.4, 4.9))
        fig.canvas._set_device_pixel_ratio(ratio)
        for ax in grid.flat:
            ax.imshow(np.zeros((8, 8)))
            ax.set_title("z = 10 µm")
        fig.suptitle("a title")
        dpi = fig.dpi
        pubfig.tight_layout(fig)
        assert fig.dpi == dpi and fig._original_dpi == dpi / ratio  # the screen's own again
        boxes = [ax.get_position().bounds for ax in grid.flat]
        plt.close(fig)
        return boxes

    assert laid_out(2) == laid_out(1)
