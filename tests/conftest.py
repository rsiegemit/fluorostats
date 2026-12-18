import os

# Every process of a test session (the test workers, the jobs they start and those jobs'
# workers) keeps to one native BLAS / OpenMP thread, set before numpy loads: thirty-two test
# workers that each sized a pool to every core oversubscribed a shared machine, whose watchdog
# then killed them as runaways. Results do not depend on it (EXP-4); a value set is kept.
for _name in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(_name, "1")

import matplotlib  # noqa: E402
import pytest  # noqa: E402


@pytest.fixture(autouse=True)
def _restore_rcparams():
    """Each test starts from the rcParams the worker had before it: the figure entry
    points set a theme globally (`pubfig.apply_style`), which would otherwise follow
    into whichever test the worker runs next (e.g. the house theme's tight
    ``savefig.bbox`` padding a 50-dpi 1-inch save to 60 px)."""
    with matplotlib.rc_context():
        yield
