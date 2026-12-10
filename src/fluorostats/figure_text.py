"""Figure text in any script: glyphs the theme's font lacks are drawn, never dropped.

Condition names and labels come from folder and file names, so a figure can be
asked to draw CJK, full-width forms or emoji that the theme's font (e.g. Helvetica
Neue) does not have; matplotlib would draw an empty box and warn. `make_drawable`
(called by `pubfig.save_figure` on every figure the library saves) gives such a
text a fallback chain of the installed fonts that have its missing glyphs
(:data:`FALLBACK_FONTS`), and spells out a glyph no installed font has by its
Unicode name ("[test tube]"). A text whose every glyph its own font has is left
exactly as it is, so a figure without such text is unchanged.
"""

from __future__ import annotations

import unicodedata
from functools import lru_cache

from matplotlib import font_manager
from matplotlib.figure import Figure
from matplotlib.font_manager import FontProperties
from matplotlib.ft2font import FT2Font
from matplotlib.text import Text
from matplotlib.ticker import Formatter

# Fonts tried, in order, for glyphs a text's own font lacks: CJK and full-width forms
# (macOS Hiragino and PingFang, Linux Noto CJK and Source Han, Windows Microsoft
# YaHei), wide-coverage Unicode fonts, then emoji and symbol fonts with outlines.
# Fonts that are not installed, or that matplotlib cannot draw (colour-bitmap emoji),
# are skipped.
FALLBACK_FONTS = (
    "Hiragino Sans",
    "Hiragino Sans GB",
    "PingFang SC",
    "Noto Sans CJK SC",
    "Noto Sans CJK JP",
    "Source Han Sans SC",
    "Microsoft YaHei",
    "Arial Unicode MS",
    "Apple Color Emoji",
    "Noto Emoji",
    "Segoe UI Emoji",
    "Segoe UI Symbol",
    "Apple Symbols",
    "DejaVu Sans",
)

# Marks drawn as part of the glyph before them (variation selectors, joiners): left out
# when no font draws them, as they say nothing alone.
_SILENT = ("Mn", "Me", "Cf")


def make_drawable(fig: Figure) -> None:
    """Give every text of ``fig`` whose font lacks some of its glyphs a fallback
    chain of installed fonts that have them, and spell out by name a glyph none
    has. Tick labels are made first (as drawing would), so they are included; an
    axis whose labels need spelling out gets a formatter that spells them, since
    drawing sets tick labels again from the formatter."""
    for ax in fig.axes:
        for axis in (ax.xaxis, ax.yaxis):
            labels = axis.get_ticklabels()
            if any(_fix(t) for t in labels):
                prop = labels[0].get_fontproperties()
                axis.set_major_formatter(_Spelled(axis.get_major_formatter(), prop))
    for text in fig.findobj(Text):
        _fix(text)


def _respell(s: str, prop: FontProperties) -> tuple[str, list[str]]:
    """``s`` with each glyph no font has spelled out, and the fallback fonts that
    draw the rest of what the font of ``prop`` lacks."""
    if s.isascii() or "$" in s:  # mathtext draws with its own fonts
        return s, []
    own = _charmap(font_manager.findfont(prop))
    missing = {c for c in s if not c.isspace() and ord(c) not in own}
    if not missing:
        return s, []
    extra = [name for name, cmap in _fallbacks() if any(ord(c) in cmap for c in missing)]
    drawable = own.union(*(dict(_fallbacks())[name] for name in extra))
    return "".join(c if c.isspace() or ord(c) in drawable else _spelled(c) for c in s), extra


def _fix(text: Text) -> bool:
    """Make ``text`` drawable (`_respell`); whether its words had to change."""
    if text.get_usetex():
        return False
    s = text.get_text()
    spelled, extra = _respell(s, text.get_fontproperties())
    if extra:
        text.set_fontfamily([*text.get_fontfamily(), *extra])
    text.set_text(spelled)
    return spelled != s


class _Spelled(Formatter):
    """A tick formatter's labels with the glyphs no font has spelled out."""

    def __init__(self, inner: Formatter, prop: FontProperties):
        self.inner, self.prop = inner, prop

    def __call__(self, x, pos=None) -> str:
        return _respell(self.inner(x, pos), self.prop)[0]

    def format_ticks(self, values) -> list[str]:
        return [_respell(s, self.prop)[0] for s in self.inner.format_ticks(values)]


def _spelled(c: str) -> str:
    """A glyph no installed font draws, in words: "[test tube]" for 🧪."""
    if unicodedata.category(c) in _SILENT:
        return ""
    name = unicodedata.name(c, "")
    return f"[{name.lower()}]" if name else "?"


@lru_cache(maxsize=None)
def _charmap(path: str) -> frozenset[int]:
    """The code points the font file at ``path`` has glyphs for."""
    return frozenset(FT2Font(path).get_charmap())


@lru_cache(maxsize=1)
def _fallbacks() -> tuple[tuple[str, frozenset[int]], ...]:
    """The installed, drawable fonts of :data:`FALLBACK_FONTS`, with their code points."""
    installed = {f.name: f.fname for f in font_manager.fontManager.ttflist}
    out = []
    for name in FALLBACK_FONTS:
        # matplotlib's PDF writer names a Type 3 glyph after its font file, in ASCII
        # only: a font in a non-ASCII file (macOS "ヒラギノ角ゴシック W3.ttc") breaks it
        if name not in installed or not installed[name].isascii():
            continue
        try:
            FT2Font(installed[name]).set_size(12, 72)
        except RuntimeError:  # a colour-bitmap font: matplotlib cannot scale or draw it
            continue
        out.append((name, _charmap(installed[name])))
    return tuple(out)


__all__ = ["FALLBACK_FONTS", "make_drawable"]
