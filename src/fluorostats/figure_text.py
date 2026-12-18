"""Figure text in any script: glyphs the theme's font lacks are drawn, never dropped.

Condition names and labels come from folder and file names, so a figure can be
asked to draw CJK, full-width forms or emoji that the theme's font (e.g. Helvetica
Neue) does not have; matplotlib would draw an empty box and warn. `make_drawable`
(called by `pubfig.save_figure` on every figure the library saves) gives such a
text a fallback chain of the installed fonts that have its missing glyphs
(:data:`FALLBACK_FONTS`), and spells out a glyph no installed font has by its
Unicode name ("[test tube]"). A text whose every glyph its own font has is left
exactly as it is, so a figure without such text is unchanged. A right-to-left name
(Hebrew, Arabic) is put in the order it is drawn (`visual_order`) only for a matplotlib
that draws text in the order it is given; matplotlib 3.11 and later lay text out
themselves (bidirectional order and Arabic joining), so it is given to them as written.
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
# YaHei), wide-coverage Unicode fonts, then emoji and symbol fonts with outlines. Hiragino
# Sans GB has no Regular weight (matplotlib draws the Light one, with a warning), so the
# faces that have one come before it: a Chinese name is then as heavy as the Latin beside it.
# Fonts that are not installed, or that matplotlib cannot draw (colour-bitmap emoji),
# are skipped.
FALLBACK_FONTS = (
    "Hiragino Sans",
    "PingFang SC",
    "Arial Unicode MS",
    "Hiragino Sans GB",
    "Noto Sans CJK SC",
    "Noto Sans CJK JP",
    "Source Han Sans SC",
    "Microsoft YaHei",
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
# The variation selectors and the zero-width joiner: some fonts (DejaVu) hold them as empty
# glyphs, which would keep them in a text whose emoji is spelled out.
_MARKS_OF_GLYPHS = dict.fromkeys([*range(0xFE00, 0xFE10), 0x200D])

# matplotlib 3.11 lays text out with libraqm (right-to-left order, Arabic joining): a name
# reordered here would be reordered again, drawn backwards
_LAYS_OUT = hasattr(FT2Font, "_layout")


def _ordered(s: str) -> str:
    """``s`` in the order matplotlib should be given it: as written when it lays text
    out itself, else in visual order."""
    return s if _LAYS_OUT else visual_order(s)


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
    undrawn = {c for c in s if not c.isspace() and ord(c) not in drawable}
    if undrawn:  # a mark that went with a glyph spelled out says nothing, even if a font draws it
        s = s.translate(_MARKS_OF_GLYPHS)
    return "".join(_spelled(c) if c in undrawn else c for c in s), extra


def _fix(text: Text) -> bool:
    """Make ``text`` drawable (`_ordered`, then `_respell`); whether its words had
    to change. A text made drawable already is left as it is (its order is visual)."""
    if text.get_usetex():
        return False
    s = text.get_text()
    if getattr(text, "_drawn_as", None) == s:
        return False
    spelled, extra = _respell(_ordered(s), text.get_fontproperties())
    if extra:
        text.set_fontfamily([*text.get_fontfamily(), *extra])
    text.set_text(spelled)
    text._drawn_as = spelled  # type: ignore[attr-defined]
    return spelled != s


# Bidirectional classes read right to left (Hebrew, Arabic letters and Arabic-Indic digits),
# and left to right; every other character takes the direction around it.
_RTL = ("R", "AL")
_LTR = ("L", "EN")
_MIRROR = str.maketrans("()[]{}<>«»‹›", ")(][}{><»«›‹")


def visual_order(s: str) -> str:
    """``s`` in the order its characters are drawn left to right, for a renderer with no
    bidirectional layout (matplotlib): a name written right to left (Hebrew, Arabic) has
    its right-to-left runs reversed and its runs laid out from the right, digits and
    Latin words inside it kept in their own order. A text with no right-to-left
    character is returned as it is. Arabic letters are first given the forms that join
    them to their neighbours (`_joined`)."""
    kinds = [unicodedata.bidirectional(c) for c in s]
    if not any(k in _RTL for k in kinds):
        return s
    s = _joined(s)
    kinds = [unicodedata.bidirectional(c) for c in s]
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
    base = next(("R" if x == "A" else x) for x in strong if x)
    # a neutral takes its neighbours' direction when they agree, else the text's own
    resolved: list[str] = []
    for i, own in enumerate(strong):
        if own is None:
            before = next(("R" if x == "A" else x for x in reversed(strong[:i]) if x), base)
            after = next(("R" if x == "A" else x for x in strong[i + 1 :] if x), base)
            resolved.append(before if before == after else base)
        else:
            resolved.append(own)
    runs: list[tuple[str, str]] = []
    for c, k in zip(s, resolved):
        if runs and runs[-1][0] == k:
            runs[-1] = (k, runs[-1][1] + c)
        else:
            runs.append((k, c))
    # right to left, a bracket faces the other way: "(" is drawn as ")" (Unicode mirroring)
    drawn = [text[::-1].translate(_MIRROR) if k == "R" else text for k, text in runs]
    return "".join(reversed(drawn) if base == "R" else drawn)


@lru_cache(maxsize=1)
def _arabic_forms() -> dict[str, dict[str, str]]:
    """Each Arabic letter's presentation forms (isolated, final, initial, medial), read
    from the Unicode data of the Arabic Presentation Forms-B block."""
    forms: dict[str, dict[str, str]] = {}
    for cp in range(0xFE70, 0xFEFF):
        parts = unicodedata.decomposition(chr(cp)).split()
        if len(parts) == 2 and parts[0] in ("<isolated>", "<final>", "<initial>", "<medial>"):
            forms.setdefault(chr(int(parts[1], 16)), {})[parts[0].strip("<>")] = chr(cp)
    return forms


def _joined(s: str) -> str:
    """``s`` with each Arabic letter in the form that joins it to the letters beside it
    (as a shaping engine would; matplotlib draws every letter isolated otherwise). Marks
    between letters (vowel signs) do not break a join."""
    forms = _arabic_forms()

    def neighbour(i: int, step: int) -> str | None:
        i += step
        while 0 <= i < len(s) and unicodedata.category(s[i]) == "Mn":
            i += step
        return s[i] if 0 <= i < len(s) else None

    out = []
    for i, c in enumerate(s):
        own = forms.get(c)
        if not own:
            out.append(c)
            continue
        before, after = neighbour(i, -1), neighbour(i, 1)
        # a letter joins the one before when that one joins forward (has an initial form)
        back = before is not None and "initial" in forms.get(before, {}) and "final" in own
        ahead = after is not None and "initial" in own and "final" in forms.get(after, {})
        form = (
            "medial" if back and ahead else "final" if back else "initial" if ahead else "isolated"
        )
        out.append(own.get(form, c))
    return "".join(out)


class _Spelled(Formatter):
    """A tick formatter's labels with the glyphs no font has spelled out."""

    def __init__(self, inner: Formatter, prop: FontProperties):
        self.inner, self.prop = inner, prop

    def __call__(self, x, pos=None) -> str:
        return _respell(_ordered(self.inner(x, pos)), self.prop)[0]

    def format_ticks(self, values) -> list[str]:
        return [_respell(_ordered(s), self.prop)[0] for s in self.inner.format_ticks(values)]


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
