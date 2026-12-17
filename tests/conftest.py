import matplotlib
import pytest


@pytest.fixture(autouse=True)
def _restore_rcparams():
    """Each test starts from the rcParams the worker had before it: the figure entry
    points set a theme globally (`pubfig.apply_style`), which would otherwise follow
    into whichever test the worker runs next (e.g. the house theme's tight
    ``savefig.bbox`` padding a 50-dpi 1-inch save to 60 px)."""
    with matplotlib.rc_context():
        yield
