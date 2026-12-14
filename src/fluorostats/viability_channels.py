"""Which channels of a Live/Dead stack are live and dead, by their names: the dye
vocabulary of dyes.json (which the interface reads too), the guess by position when no
name says, and the note a run keeps when a channel may be the wrong stain. Imported
from `viability` too."""

from __future__ import annotations

import json
import re
from pathlib import Path

from . import notes

# Well-known Live/Dead dyes, matched in channel names when a run does not give its
# channel indices; the vocabulary is dyes.json, which the interface reads too. Live:
# calcein, FITC/fluorescein, 488 nm dyes, the words "live" and "green". Dead: propidium
# iodide, ethidium homodimer, SYTOX, 7-AAD, DRAQ7, TO-PRO, TRITC-type reds, 561/594/640
# nm lines, "dead" and "red". A laser line or colour (``imaged_as``) is only how the
# microscope names a channel: a match is the likely role, never proof, and a dye's own
# name outranks it ("SYTOX Green" is dead). Reporters (GFP, mCherry) mark cells whatever
# their state, so they are no Live/Dead dye.
_DYES = json.loads(Path(__file__).with_name("dyes.json").read_text(encoding="utf-8"))
_SECTIONS = ("dyes", "filter_sets", "words", "imaged_as")


def _any_of(patterns: list[str]) -> re.Pattern:
    return re.compile("|".join(patterns), re.IGNORECASE)


LIVE_DYES = _any_of([p for s in _SECTIONS for p in _DYES["live"].get(s, [])])
DEAD_DYES = _any_of([p for s in _SECTIONS for p in _DYES["dead"].get(s, [])])
# Each role named as a dye, a filter set or the word itself: not by a laser line or colour.
_NAMED = {
    role: _any_of([p for s in _SECTIONS if s != "imaged_as" for p in _DYES[role].get(s, [])])
    for role in ("live", "dead")
}
# How a microscope names a channel by its laser line or colour, not by its dye.
_IMAGED_AS = _any_of(_DYES["live"]["imaged_as"] + _DYES["dead"]["imaged_as"])
# Channels never taken as live or dead, by name or by position: nuclear stains (DAPI,
# Hoechst, DRAQ5, NucBlue) mark every cell, fixed-cell stains (phalloidin, Ki-67, an
# antibody) need cells already fixed, apoptosis markers (Annexin V, caspase, TUNEL) mark
# dying cells, and transmitted light (brightfield, DIC, phase) is no stain
# ("Phalloidin-488" is no live dye for its 488, nor "Annexin V-FITC" for its FITC).
NOT_LIVE_DEAD = _any_of(_DYES["nuclear_or_transmitted"] + _DYES["not_live_dead"])
# A name that only numbers its channel ("Ch1", "C2", "Channel 3"): no dye, so the channel is
# named by its place (dyes.json's "placeholder", which the interface reads too).
PLACEHOLDER = _any_of([_DYES["placeholder"]])


def _names_role(name: str, pattern: re.Pattern, other: re.Pattern) -> bool:
    """Whether ``name`` names the role of ``pattern``: it matches, and the other role's
    match is no stronger (a dye name outranks a laser line or colour: "SYTOX Green")."""
    if not pattern.search(name) or NOT_LIVE_DEAD.search(name):
        return False
    dye = _IMAGED_AS.sub(" ", name)
    return bool(pattern.search(dye)) or not other.search(dye)


def imaged_as_only(
    channel_names: list[str], live: int | None = None, dead: int | None = None
) -> dict[str, str]:
    """The roles `live_dead_channels` takes by a channel's laser line or colour alone
    ("488 nm", "Red", "Phalloidin-561" aside), each with that channel's name: the likely
    role, never proof, so a run reports it as a guess. A given index (``live`` /
    ``dead``) is the user's word; a role no name shows is `channel_note`'s."""
    guessed = {}
    for role, given, dyes, other in (
        ("live", live, LIVE_DYES, DEAD_DYES),
        ("dead", dead, DEAD_DYES, LIVE_DYES),
    ):
        named = [n for n in channel_names if _names_role(n, dyes, other)] if given is None else []
        if named and not _NAMED[role].search(named[0]):
            guessed[role] = named[0]
    return guessed


# What `live_dead_channels` says when only a channel that is no live or dead stain is left
# for a role (it refuses the stack): a nuclear stain or transmitted light, else an apoptosis
# marker or a fixed-cell stain (`NOT_LIVE_DEAD`).
NUCLEAR_LEFT = "is a nuclear stain or transmitted light, not a"
DEATH_LEFT = "is an apoptosis marker or a fixed-cell stain, not a"
_NUCLEAR = _any_of(_DYES["nuclear_or_transmitted"])


def channel_note(channel_names: list[str], live: int | None = None, dead: int | None = None) -> str:
    """Why a stack's live and dead channels may be wrong, or ``""`` when each is
    either given (``live`` / ``dead``) or found by a dye name (`LIVE_DYES` /
    `DEAD_DYES`). A stack whose names show neither dye (a DAPI and far-red stack
    among Live/Dead stacks) gets its channels by position in `live_dead_channels`,
    so its readouts measure the wrong stains; one whose channel left for a role is a
    nuclear stain or transmitted light is refused there instead, and the note says it
    cannot be measured, as the run will find."""
    missing = [
        role
        for role, given, dyes, other in (
            ("live", live, LIVE_DYES, DEAD_DYES),
            ("dead", dead, DEAD_DYES, LIVE_DYES),
        )
        if given is None and not any(_names_role(n, dyes, other) for n in channel_names)
    ]
    if not missing:
        return ""
    names = ", ".join(channel_names) or "none"
    said = f"no channel name shows a {' or '.join(missing)} dye (channels: {names})"
    try:
        with notes.quiet():  # only whether it is refused: the run warns of a guess itself
            live_dead_channels(channel_names, live, dead)
    except ValueError as e:
        left = next((w for w in (NUCLEAR_LEFT, DEATH_LEFT) if w in str(e)), None)
        if left:
            role = "live" if "the live channel" in str(e) else "dead"
            return (
                f"{said}, and the channel left for {role} {left.removesuffix(', not a')}, "
                f"so it cannot be measured until its {role} channel is chosen"
            )
    return f"{said}; taken by position, so it may be the wrong stain"


def live_dead_channels(
    channel_names: list[str], live: int | None = None, dead: int | None = None
) -> tuple[int, int]:
    """Indices ``(live, dead)`` of the live and dead channels among ``channel_names``.

    An index given explicitly is used as is. Otherwise the first channel whose name
    names the role (`LIVE_DYES` / `DEAD_DYES`, a dye name outranking a laser line or
    colour) is chosen; with no match the channel is a guess by position (live 0, dead 1),
    announced with a RuntimeWarning: the first channel from there that the other role
    has not taken and that is no nuclear stain, fixed-cell stain or transmitted light
    (`NOT_LIVE_DEAD`). Raises ValueError when only such a channel is left for a role (it
    is asked for instead), if both resolve to one channel, or an index is negative or
    past the channel count.
    """

    def by_name(given, pattern, other):
        if given is not None:
            return given
        found = (i for i, name in enumerate(channel_names) if _names_role(name, pattern, other))
        return next(found, None)

    def guess(role, preferred, taken):
        order = sorted(range(len(channel_names)), key=lambda i: i != preferred)
        free = [i for i in order if i != taken]
        stained = [i for i in free if not NOT_LIVE_DEAD.search(channel_names[i])]
        if free and not stained:
            # only a nuclear stain or transmitted light is left: it marks every cell (or
            # none), so counting it as live or dead is no viability; ask instead
            left = ", ".join(channel_names[i] for i in free)
            why = NUCLEAR_LEFT if _NUCLEAR.search(left) else DEATH_LEFT
            raise ValueError(
                f"no channel name identifies the {role} channel among {channel_names}, "
                f"and the channel left by position ({left}) {why} {role} dye; "
                f"set {role}_channel to choose it"
            )
        # a one-channel stack has none free: the preferred index, refused below
        default = (stained or [preferred])[0]
        notes.warn(
            f"no channel name identifies the {role} channel among "
            f"{channel_names}; using channel {default} by position. Set "
            f"{role}_channel in the manifest if that is wrong.",
            RuntimeWarning,
            stacklevel=3,
        )
        return default

    if len(channel_names) == 1:  # no stain to guess for the other role: refuse before guessing
        raise ValueError(
            f"the file has one channel {channel_names}; Live/Dead needs a live and a dead "
            "channel: use a stack that holds both stains"
        )
    li = by_name(live, LIVE_DYES, DEAD_DYES)
    di = by_name(dead, DEAD_DYES, LIVE_DYES)
    if li is None:
        li = guess("live", 0, di)
    if di is None:
        di = guess("dead", 1, li)
    if min(li, di) < 0:
        raise ValueError(f"channel indices must not be negative, got live {li}, dead {di}")
    if li == di:
        raise ValueError(
            f"live and dead are both channel {li} of {channel_names}; set "
            "live_channel and dead_channel explicitly"
        )
    if max(li, di) >= len(channel_names):
        fix = (
            "set live_channel and dead_channel to channels it has"
            if len(channel_names) > 1
            else "Live/Dead needs a live and a dead channel: use a stack that holds both stains"
        )
        raise ValueError(
            f"channel {max(li, di)} requested but the file has "
            f"{len(channel_names)} channels {channel_names}; {fix}"
        )
    return li, di


__all__ = [
    "LIVE_DYES",
    "DEAD_DYES",
    "NOT_LIVE_DEAD",
    "PLACEHOLDER",
    "DEATH_LEFT",
    "NUCLEAR_LEFT",
    "imaged_as_only",
    "channel_note",
    "live_dead_channels",
]
