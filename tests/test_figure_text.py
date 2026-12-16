"""Tests for fluorostats.figure_text: every glyph of a figure's text is drawn or
spelled out, never a silent box, and text the theme's font draws is untouched."""

import io
import warnings

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import pytest  # noqa: E402
from matplotlib.text import Text  # noqa: E402

from fluorostats import figure_text, pubfig  # noqa: E402

NAMES = ["明胶 水凝胶", "A／B (fullwidth slash)", "🧪 dextran 🔬", "µ-slide 5 µm"]


def _figure(labels):
    pubfig.apply_style("house")
    fig, ax = plt.subplots(figsize=(4, 3))
    ax.bar(range(len(labels)), range(1, len(labels) + 1))
    ax.set_xticks(range(len(labels)), labels)
    ax.set_title(labels[0])
    return fig


def _png(fig, tmp_path, name):
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        pubfig.save_figure(fig, {tmp_path / name: 72})
    missing = [str(w.message) for w in caught if "missing from font" in str(w.message)]
    return (tmp_path / name).read_bytes(), missing


def test_no_glyph_is_dropped_from_hostile_condition_names(tmp_path):
    _, missing = _png(_figure(NAMES), tmp_path, "names.png")
    assert missing == []


def test_a_glyph_no_installed_font_has_is_spelled_out(monkeypatch):
    monkeypatch.setattr(figure_text, "_fallbacks", lambda: ())
    fig = plt.figure()
    text = fig.text(0, 0, "🧪 dextran\ufe0f")
    figure_text.make_drawable(fig)
    assert text.get_text() == "[test tube] dextran"
    plt.close(fig)


def test_the_marks_of_a_text_with_a_glyph_spelled_out_go_even_if_a_font_draws_them(monkeypatch):
    # a font with the variation selector and the joiner (DejaVu on Linux) but not the emoji
    charmap = figure_text._charmap
    monkeypatch.setattr(figure_text, "_charmap", lambda path: charmap(path) | {0xFE0F, 0x200D})
    monkeypatch.setattr(figure_text, "_fallbacks", lambda: ())
    fig = plt.figure()
    text = fig.text(0, 0, "🧪\ufe0f a\ufe0f 🧪\u200d🧪")
    figure_text.make_drawable(fig)
    assert text.get_text() == "[test tube] a [test tube][test tube]"
    plt.close(fig)


def test_a_fallback_font_is_added_only_for_the_glyphs_it_has(monkeypatch):
    own = figure_text._charmap(matplotlib.font_manager.findfont(Text().get_fontproperties()))
    cjk = frozenset({ord("明")})
    monkeypatch.setattr(figure_text, "_fallbacks", lambda: (("Other", frozenset()), ("CJK", cjk)))
    fig = plt.figure()
    text = fig.text(0, 0, "明 a")
    assert ord("a") in own and ord("明") not in own
    figure_text.make_drawable(fig)
    assert text.get_text() == "明 a" and text.get_fontfamily()[-1] == "CJK"
    assert "Other" not in text.get_fontfamily()
    plt.close(fig)


def test_text_the_theme_font_draws_is_left_exactly_as_it_was(tmp_path):
    labels = ["Control", "Treated 10 % w/v", "µ-slide 5 µm", "$\\lambda$ (µm)"]
    drawn, missing = _png(_figure(labels), tmp_path, "plain.png")
    pubfig.apply_style("house")
    fig = _figure(labels)
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=72)
    plt.close(fig)
    assert missing == [] and drawn == buf.getvalue()


def test_only_installed_drawable_fonts_are_fallbacks(monkeypatch):
    class Font:
        def __init__(self, path):
            self.path = path

        def set_size(self, *_):
            if self.path == "bitmap.ttf":
                raise RuntimeError("invalid pixel size")

        def get_charmap(self):
            return {0x660E: 1}

    entries = [matplotlib.font_manager.FontEntry(fname=f, name=n) for f, n in
               [("bitmap.ttf", "Apple Color Emoji"), ("ヒラギノ.ttc", "Hiragino Sans"),
                ("cjk.ttf", "Hiragino Sans GB")]]  # fmt: skip
    monkeypatch.setattr(figure_text, "FT2Font", Font)
    monkeypatch.setattr(figure_text.font_manager.fontManager, "ttflist", entries)
    figure_text._fallbacks.cache_clear()
    figure_text._charmap.cache_clear()
    try:
        assert figure_text._fallbacks() == (("Hiragino Sans GB", frozenset({0x660E})),)
    finally:
        figure_text._fallbacks.cache_clear()
        figure_text._charmap.cache_clear()


@pytest.mark.parametrize("char, spelled", [("\u0378", "?"), ("\u200d", "")])
def test_an_unnamed_or_joining_character_is_spelled_as_nothing_misleading(char, spelled):
    assert figure_text._spelled(char) == spelled


def test_tick_labels_stay_spelled_out_when_drawing_sets_them_again(monkeypatch):
    monkeypatch.setattr(figure_text, "_fallbacks", lambda: ())
    fig, ax = plt.subplots()
    ax.bar(["🧪 a", "b"], [1, 2])
    tex = fig.text(0, 0, "🧪", usetex=True)  # TeX draws its own text: left to it
    figure_text.make_drawable(fig)
    fmt = ax.xaxis.get_major_formatter()
    assert fmt(0, 0) == "[test tube] a" and fmt.format_ticks([0, 1]) == ["[test tube] a", "b"]
    assert tex.get_text() == "🧪"
    plt.close(fig)


def test_a_tight_layout_is_measured_on_the_text_that_will_be_drawn(monkeypatch):
    monkeypatch.setattr(figure_text, "_fallbacks", lambda: ())
    fig = plt.figure()
    fig.add_subplot().set_title("🧪")
    with warnings.catch_warnings():
        warnings.simplefilter("error")  # no missing-glyph warning while laying out
        pubfig.tight_layout(fig)
    assert fig.axes[0].get_title() == "[test tube]"
    plt.close(fig)


@pytest.mark.parametrize(
    ("logical", "drawn"),
    [
        ("Gel 2 mm", "Gel 2 mm"),  # no right-to-left letter: as it is
        ("שלום", "םולש"),
        ("הידרוג'ל 10%", "10% ל'גורדיה"),  # the number and its sign keep their order
        ("ג׳ל 1.5 mm", "1.5 mm ל׳ג"),
        (
            "هيدروجيل ١٢٪",
            "٪١٢ \ufede\ufef4\ufe9f\ufeed\ufead\ufeaa\ufef4\ufeeb",
        ),  # letters joined; digits keep their order
        ("بيت", "\ufe96\ufef4\ufe91"),  # beh, yeh, teh: initial, medial, final
        ("بَيت", "\ufe96\ufef4\u064e\ufe91"),  # a vowel sign between letters keeps them joined
        ("Glass ג׳ל", "Glass ל׳ג"),  # a Latin start reads left to right
        ("שלום (n=2)", "(n=2) םולש"),  # brackets around a Latin part face it
    ],
)
def test_right_to_left_names_are_drawn_in_visual_order(logical, drawn):
    assert figure_text.visual_order(logical) == drawn


def test_a_right_to_left_name_is_reordered_once_however_often_it_is_made_drawable(monkeypatch):
    monkeypatch.setattr(figure_text, "_LAYS_OUT", False)  # a matplotlib that draws text as given
    fig = _figure(["שלום", "Gel"])
    figure_text.make_drawable(fig)
    figure_text.make_drawable(fig)
    fig.canvas.draw()
    ax = fig.axes[0]
    assert ax.get_title() == "םולש"
    assert [t.get_text() for t in ax.get_xticklabels()] == ["םולש", "Gel"]
    figure_text.make_drawable(fig)
    fig.canvas.draw()
    assert [t.get_text() for t in ax.get_xticklabels()] == ["םולש", "Gel"]
    plt.close(fig)


def test_a_matplotlib_that_lays_text_out_itself_is_given_names_as_written(monkeypatch):
    # matplotlib 3.11 orders right-to-left text and joins Arabic letters itself: a name
    # put in visual order first would be drawn backwards and unjoined (r15 depth walk N5)
    assert figure_text._LAYS_OUT == hasattr(figure_text.FT2Font, "_layout")
    monkeypatch.setattr(figure_text, "_LAYS_OUT", True)
    fig, ax = plt.subplots()
    ax.bar(["مجموعة التحكم", "Gel"], [1, 2])
    ax.set_title("مجموعة التحكم (n=3)")
    figure_text.make_drawable(fig)
    fig.canvas.draw()
    assert ax.get_title() == "مجموعة التحكم (n=3)"
    assert [t.get_text() for t in ax.get_xticklabels()] == ["مجموعة التحكم", "Gel"]
    plt.close(fig)


def test_a_spelled_tick_label_keeps_its_right_to_left_name_as_written(monkeypatch):
    monkeypatch.setattr(figure_text, "_LAYS_OUT", True)
    hebrew = frozenset(map(ord, "שלום"))  # a font with the name's letters but no test tube
    monkeypatch.setattr(figure_text, "_fallbacks", lambda: (("Hebrew", hebrew),))
    fig, ax = plt.subplots()
    ax.bar(["🧪 שלום", "b"], [1, 2])
    figure_text.make_drawable(fig)
    fmt = ax.xaxis.get_major_formatter()
    assert fmt(0, 0) == "[test tube] שלום" and fmt.format_ticks([0, 1]) == ["[test tube] שלום", "b"]
    plt.close(fig)
