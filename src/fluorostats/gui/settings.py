"""Configuration of one GUI server: which folders it may read, where it works, its token."""

from __future__ import annotations

import secrets
from dataclasses import dataclass, field
from pathlib import Path

from ..gui_defaults import DEFAULT_MAX_JOBS, DEFAULT_PREVIEWS, DEFAULT_WORKDIR

STATIC_DIR = Path(__file__).parent / "static"
# The only address the server binds and its pages are loaded from (the desktop shell's
# engine.rs names the same one).
LOOPBACK = "127.0.0.1"


@dataclass(frozen=True)
class GuiSettings:
    """Everything the app needs, fixed at start-up.

    roots : folders the GUI may browse and read (resolved; reads elsewhere are refused).
    workdir : where jobs keep their manifests, logs and default outputs.
    token : per-launch secret every API request must carry (header or cookie).
    max_jobs : analyses that run at once; others wait in the queue.
    static_dir : the built web UI (``index.html`` + assets).
    previews : live previews kept in memory for their overlays and 3D meshes (a
        server that several browsers share, such as the end-to-end tests', keeps more).
    desktop : served to the desktop app's window (`desktop`), whose pages get a strict
        content security policy.
    granted : folders the user chose in the desktop app (its Open dialog, a drop) outside
        the roots, an external drive say (`files.grant_roots`); readable like the roots.
    """

    roots: tuple[Path, ...]
    workdir: Path = DEFAULT_WORKDIR
    token: str = field(default_factory=lambda: secrets.token_urlsafe(24))
    max_jobs: int = DEFAULT_MAX_JOBS
    static_dir: Path = STATIC_DIR
    previews: int = DEFAULT_PREVIEWS
    desktop: bool = False
    granted: list[Path] = field(default_factory=list, compare=False, hash=False)

    @classmethod
    def create(
        cls,
        roots: list[str | Path] | None = None,
        workdir: str | Path | None = None,
        **kw,
    ) -> GuiSettings:
        """Settings with resolved roots (default: the home folder) and a ready workdir."""
        resolved = tuple(Path(r).expanduser().resolve() for r in (roots or [Path.home()]))
        missing = [str(r) for r in resolved if not r.is_dir()]
        if missing:
            raise ValueError(f"root folder(s) not found: {', '.join(missing)}")
        wd = Path(workdir).expanduser().resolve() if workdir else DEFAULT_WORKDIR
        (wd / "jobs").mkdir(parents=True, exist_ok=True)
        return cls(roots=resolved, workdir=wd, **kw)

    @property
    def browsable(self) -> tuple[Path, ...]:
        """Folders the user may browse: the roots, then the folders they chose in the app."""
        return (*self.roots, *self.granted)

    @property
    def readable(self) -> tuple[Path, ...]:
        """Folders the GUI may read files from: the roots, the folders chosen, its own workdir."""
        return (*self.browsable, self.workdir)


__all__ = ["DEFAULT_WORKDIR", "LOOPBACK", "STATIC_DIR", "GuiSettings"]
