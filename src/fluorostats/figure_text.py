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
            if any([_fix(t) for t in labels]) and not isinstance(
                axis.get_major_formatter(), _Spelled
            ):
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
    """Make ``text`` drawable (`visual_order`, then `_respell`); whether its words had
    to change. A text made drawable already is left as it is (its order is visual)."""
    if text.get_usetex():
        return False
    s = text.get_text()
    if getattr(text, "_drawn_as", None) == s:
        return False
    spelled, extra = _respell(visual_order(s), text.get_fontproperties())
    if extra:
        text.set_fontfamily([*text.get_fontfamily(), *extra])
    text.set_text(spelled)
    text._drawn_as = spelled  # type: ignore[attr-defined]
    return spelled != s


# Bidirectional classes read right to left (Hebrew, Arabic letters and Arabic-Indic digits),
# and left to right; every other character takes the direction around it.
_RTL = ("R", "AL")
_LTR = ("L", "EN")


def visual_order(s: str) -> str:
    """``s`` in the order its characters are drawn left to right, for a renderer with no
    bidirectional layout (matplotlib): a name written right to left (Hebrew, Arabic) has
    its right-to-left runs reversed and its runs laid out from the right, digits and
    Latin words inside it kept in their own order. A text with no right-to-left
    character is returned as it is. (Arabic letters are drawn in their isolated forms.)"""
    kinds = [unicodedata.bidirectional(c) for c in s]
    if not any(k in _RTL for k in kinds):
        return s
    # Arabic-Indic digits ("A") sit as right-to-left text does but keep their own order
    strong = ["R" if k in _RTL else "A" if k == "AN" else "L" if k in _LTR else None for k in kinds]
    # a separator between digits ("1.5", "١٫٥") and a sign touching European digits
    # ("10%") belong to the number, as in the Unicode bidirectional algorithm (W4, W5)
    for i, k in enumerate(kinds):
        near = [kinds[j] for j in (i - 1, i + 1) if 0 <= j < len(kinds)]
        if k in ("ES", "CS") and len(near) == 2 and near[0] == near[1] and near[0] in ("EN", "AN"):
            strong[i] = "L" if near[0] == "EN" else "A"
        elif k == "ET" and "EN" in near:
            strong[i] = "L"
    base = next(("R" if k == "A" else k) for k in strong if k)
    # a neutral takes its neighbours' direction when they agree, else the text's own
    resolved = []
    for i, k in enumerate(strong):
        if k is None:
            before = next(("R" if x == "A" else x for x in reversed(strong[:i]) if x), base)
            after = next(("R" if x == "A" else x for x in strong[i + 1 :] if x), base)
            k = before if before == after else base
        resolved.append(k)
    runs: list[tuple[str, str]] = []
    for c, k in zip(s, resolved):
        if runs and runs[-1][0] == k:
            runs[-1] = (k, runs[-1][1] + c)
        else:
            runs.append((k, c))
    drawn = [text[::-1] if k == "R" else text for k, text in runs]
    return "".join(reversed(drawn) if base == "R" else drawn)


class _Spelled(Formatter):
    """A tick formatter's labels with the glyphs no font has spelled out."""

    def __init__(self, inner: Formatter, prop: FontProperties):
        self.inner, self.prop = inner, prop

    def __call__(self, x, pos=None) -> str:
        return _respell(visual_order(self.inner(x, pos)), self.prop)[0]

    def format_ticks(self, values) -> list[str]:
        return [_respell(visual_order(s), self.prop)[0] for s in self.inner.format_ticks(values)]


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


__all__ = ["FALLBACK_FONTS", "make_drawable", "visual_order"]
